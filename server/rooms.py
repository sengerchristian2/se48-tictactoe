"""Rooms: players on different devices meet in a room, chat, and play one game together.

Reusable for other games: a room holds members (with seats), a chat log and one game
object. The game is any object with

    min_players          how many must be present before act() is allowed
    act(seat, action, body)   change the game; raise RoomError for a refused move
    snapshot()           a JSON-able view of the game for the clients

Everything lives in memory and is small; a room disappears when nobody used it for a
while. Clients poll (see rooms.js) - the SE48 server forwards one short request at a time.
"""

import secrets
import threading
import time

CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I/L: easy to read on a TV
CODE_LEN = 4
MAX_ROOMS = 200
KEEP_CHAT = 100
MAX_TEXT = 300
MAX_NAME = 20
ROOM_IDLE = 30 * 60  # seconds without any request before a room is dropped
ONLINE = 8  # seconds since the last request: the member counts as online
EVICT = 90  # in a full room, a member gone this long gives their seat to a newcomer
RATE = (20, 10)  # at most 20 chat messages/moves per member in 10 seconds


class RoomError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


class Member:
    def __init__(self, name, seat, now):
        self.id = secrets.token_hex(4)  # public: the others see it
        self.key = secrets.token_urlsafe(16)  # secret: proves "I am this member"
        self.name = name
        self.seat = seat
        self.seen = now
        self.recent = []

    def public(self, now):
        return {"id": self.id, "name": self.name, "seat": self.seat, "online": now - self.seen < ONLINE}


class Room:
    def __init__(self, code, seats, game, now):
        self.code = code
        self.seats = seats
        self.game = game
        self.members = {}  # key -> Member
        self.chat = []
        self.seq = 0
        self.touched = now

    def say(self, member, kind, text, now):
        """Append to the chat log; kind "chat" from a member, "join"/"leave" from the room."""
        self.seq += 1
        self.chat.append(
            {
                "seq": self.seq,
                "kind": kind,
                "from": member.id,
                "name": member.name,
                "text": text,
                "t": int(now * 1000),
            }
        )
        del self.chat[:-KEEP_CHAT]

    def snapshot(self, member, since, now):
        return {
            "code": self.code,
            "seq": self.seq,
            "you": member.public(now),
            "members": sorted((m.public(now) for m in self.members.values()), key=lambda m: m["seat"]),
            "chat": [c for c in self.chat if c["seq"] > since],
            "game": self.game.snapshot(),
        }


def clean_name(name, seat):
    name = " ".join(str(name or "").split())[:MAX_NAME]
    return name or f"Player {seat + 1}"


def _int(value):
    try:
        return max(int(value), 0)
    except (TypeError, ValueError):
        return 0


def clean_code(code):
    return "".join(ch for ch in str(code).upper() if ch.isalnum())[:CODE_LEN]


class Rooms:
    """All rooms of one game. Thread-safe."""

    def __init__(self, new_game, seats=2, clock=time.time):
        self.new_game = new_game
        self.seats = seats
        self.clock = clock
        self.rooms = {}
        self.lock = threading.Lock()

    # --- helpers (call with the lock held) ---
    def _prune(self, now):
        for code in [c for c, r in self.rooms.items() if now - r.touched > ROOM_IDLE]:
            del self.rooms[code]

    def _room(self, code):
        room = self.rooms.get(clean_code(code))
        if not room:
            raise RoomError("There is no game with this code (any more).", 404)
        return room

    def _member(self, room, key, now):
        member = room.members.get(key) if isinstance(key, str) else None
        if not member:
            raise RoomError("You are not in this game (any more).", 403)
        member.seen = room.touched = now
        return member

    @staticmethod
    def _rate(member, now):
        member.recent = [t for t in member.recent if now - t < RATE[1]]
        if len(member.recent) >= RATE[0]:
            raise RoomError("Slow down a little.", 429)
        member.recent.append(now)

    # --- what the API offers ---
    def create(self, name=""):
        """A new room; the creator joins it at seat 0."""
        now = self.clock()
        with self.lock:
            self._prune(now)
            if len(self.rooms) >= MAX_ROOMS:
                raise RoomError("Too many games at the moment - try again later.", 503)
            while True:
                code = "".join(secrets.choice(CODE_CHARS) for _ in range(CODE_LEN))
                if code not in self.rooms:
                    break
            self.rooms[code] = Room(code, self.seats, self.new_game(), now)
        return self.join(code, name)

    def join(self, code, name="", key=None):
        """Enter a room. With the key from an earlier join (page reloaded) you get your seat
        back. Returns the snapshot plus "key", the secret for all further calls."""
        now = self.clock()
        with self.lock:
            self._prune(now)
            room = self._room(code)
            member = room.members.get(key) if isinstance(key, str) else None
            if member:
                member.seen = room.touched = now
            else:
                if len(room.members) >= room.seats:
                    gone = min(room.members.values(), key=lambda m: m.seen)
                    if now - gone.seen < EVICT:
                        raise RoomError("This game already has all its players.", 409)
                    del room.members[gone.key]
                    room.say(gone, "leave", "", now)
                taken = {m.seat for m in room.members.values()}
                seat = min(s for s in range(room.seats) if s not in taken)
                member = Member(clean_name(name, seat), seat, now)
                room.members[member.key] = member
                room.touched = now
                room.say(member, "join", "", now)
            out = room.snapshot(member, 0, now)
            out["key"] = member.key
            return out

    def poll(self, code, key, since=0):
        now = self.clock()
        with self.lock:
            room = self._room(code)
            return room.snapshot(self._member(room, key, now), _int(since), now)

    def chat(self, code, key, text, since=0):
        text = " ".join(str(text or "").split())[:MAX_TEXT]
        if not text:
            raise RoomError("Empty message.")
        now = self.clock()
        with self.lock:
            room = self._room(code)
            member = self._member(room, key, now)
            self._rate(member, now)
            room.say(member, "chat", text, now)
            return room.snapshot(member, _int(since), now)

    def act(self, code, key, action, body, since=0):
        """A game move (or other game action) of this member."""
        now = self.clock()
        with self.lock:
            room = self._room(code)
            member = self._member(room, key, now)
            if len(room.members) < room.game.min_players:
                raise RoomError("Wait for the other player.", 409)
            self._rate(member, now)
            room.game.act(member.seat, action, body)
            return room.snapshot(member, _int(since), now)

    def leave(self, code, key):
        now = self.clock()
        with self.lock:
            room = self.rooms.get(clean_code(code))
            member = room.members.pop(key, None) if room and isinstance(key, str) else None
            if member:
                room.touched = now
                room.say(member, "leave", "", now)
                if not room.members:
                    del self.rooms[room.code]
        return {}
