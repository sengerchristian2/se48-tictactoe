"""Rooms: members, seats, chat, reconnecting, limits."""

import pytest

import rooms
from rooms import RoomError, Rooms


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


class Game:
    min_players = 2

    def __init__(self):
        self.moves = []

    def act(self, seat, action, body):
        if action == "bad":
            raise RoomError("refused")
        self.moves.append((seat, action))

    def snapshot(self):
        return {"moves": self.moves}


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def r(clock):
    return Rooms(Game, seats=2, clock=clock)


def test_create_joins_at_seat_0(r):
    a = r.create("  Anna  ")
    assert len(a["code"]) == rooms.CODE_LEN and set(a["code"]) <= set(rooms.CODE_CHARS)
    assert a["you"] == {"id": a["you"]["id"], "name": "Anna", "seat": 0, "online": True}
    assert a["key"]


def test_join_seat_names_and_secret_keys(r):
    a = r.create("Anna")
    b = r.join(a["code"].lower(), "")  # codes are not case sensitive
    assert (b["you"]["seat"], b["you"]["name"]) == (1, "Player 2")
    assert [m["name"] for m in b["members"]] == ["Anna", "Player 2"]
    assert a["key"] not in str(b)


def test_full_and_rejoin_with_key(r):
    a = r.create("Anna")
    r.join(a["code"], "Ben")
    with pytest.raises(RoomError) as err:
        r.join(a["code"], "Carl")
    assert err.value.status == 409
    again = r.join(a["code"], "", a["key"])
    assert again["you"]["seat"] == 0 and again["you"]["name"] == "Anna"


def test_long_gone_member_gives_up_the_seat(r, clock):
    a = r.create("Anna")
    b = r.join(a["code"], "Ben")
    clock.now += rooms.EVICT + 1
    r.poll(a["code"], a["key"])  # Anna is still here, Ben is not
    c = r.join(a["code"], "Carl")
    assert c["you"]["seat"] == 1
    with pytest.raises(RoomError):
        r.poll(a["code"], b["key"])


def test_online(r, clock):
    a = r.create("Anna")
    b = r.join(a["code"], "Ben")
    clock.now += rooms.ONLINE + 1
    got = r.poll(a["code"], a["key"])
    assert [m["online"] for m in got["members"]] == [True, False]
    assert r.poll(a["code"], b["key"])["members"][1]["online"]


def test_chat_and_since(r):
    a = r.create("Anna")
    b = r.join(a["code"], "Ben")
    r.chat(a["code"], a["key"], "  hi \n there ")
    got = r.poll(a["code"], b["key"], 0)
    assert [(c["kind"], c["name"], c["text"]) for c in got["chat"]] == [
        ("join", "Anna", ""),
        ("join", "Ben", ""),
        ("chat", "Anna", "hi there"),
    ]
    assert r.poll(a["code"], b["key"], got["seq"])["chat"] == []
    with pytest.raises(RoomError):
        r.chat(a["code"], a["key"], "   ")


def test_answers_bring_everything_new(r):
    a = r.create("Anna")
    b = r.join(a["code"], "Ben")
    seen = r.poll(a["code"], a["key"])["seq"]
    r.chat(a["code"], b["key"], "from Ben")
    got = r.chat(a["code"], a["key"], "from Anna", seen)
    assert [c["text"] for c in got["chat"]] == ["from Ben", "from Anna"]
    got = r.act(a["code"], a["key"], "move", {}, seen)
    assert len(got["chat"]) == 2


def test_chat_limits(r):
    a = r.create("A" * 50)
    assert len(a["you"]["name"]) == rooms.MAX_NAME
    got = r.chat(a["code"], a["key"], "x" * 1000)
    assert len(got["chat"][-1]["text"]) == rooms.MAX_TEXT
    for _ in range(rooms.RATE[0] - 1):
        r.chat(a["code"], a["key"], "x")
    with pytest.raises(RoomError) as err:
        r.chat(a["code"], a["key"], "x")
    assert err.value.status == 429


def test_only_the_last_messages_are_kept(r, clock):
    a = r.create("Anna")
    for i in range(rooms.KEEP_CHAT + 10):
        clock.now += 1
        r.chat(a["code"], a["key"], str(i))
    assert len(r.poll(a["code"], a["key"])["chat"]) == rooms.KEEP_CHAT


def test_act_needs_all_players(r):
    a = r.create("Anna")
    with pytest.raises(RoomError, match="other player"):
        r.act(a["code"], a["key"], "move", {})
    b = r.join(a["code"], "Ben")
    assert r.act(a["code"], b["key"], "move", {})["game"] == {"moves": [(1, "move")]}
    with pytest.raises(RoomError, match="refused"):
        r.act(a["code"], b["key"], "bad", {})


def test_wrong_code_or_key(r):
    a = r.create("Anna")
    with pytest.raises(RoomError) as err:
        r.join("ZZZZ")
    assert err.value.status == 404
    with pytest.raises(RoomError) as err:
        r.poll(a["code"], "nope")
    assert err.value.status == 403
    with pytest.raises(RoomError):
        r.poll(a["code"], None)


def test_leave_and_empty_rooms_close(r):
    a = r.create("Anna")
    b = r.join(a["code"], "Ben")
    r.leave(a["code"], a["key"])
    got = r.poll(a["code"], b["key"])
    assert [m["name"] for m in got["members"]] == ["Ben"]
    assert got["chat"][-1]["kind"] == "leave"
    r.leave(a["code"], b["key"])
    assert a["code"] not in r.rooms
    assert r.leave("ZZZZ", "x") == {}


def test_idle_rooms_disappear_and_count_is_limited(r, clock, monkeypatch):
    a = r.create("Anna")
    clock.now += rooms.ROOM_IDLE + 1
    r.create("Ben")
    assert a["code"] not in r.rooms
    monkeypatch.setattr(rooms, "MAX_ROOMS", 2)
    r.create("Carl")
    with pytest.raises(RoomError) as err:
        r.create("Dora")
    assert err.value.status == 503
