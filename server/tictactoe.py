"""Tic Tac Toe rules on the server: the source of truth for games on two devices.

Seat 0 plays X, seat 1 plays O. Rounds alternate who starts. Used through rooms.Rooms.
"""

from rooms import RoomError

LINES = ((0, 1, 2), (3, 4, 5), (6, 7, 8), (0, 3, 6), (1, 4, 7), (2, 5, 8), (0, 4, 8), (2, 4, 6))
MARKS = ("X", "O")


def winner(board):
    """{"mark": "X"|"O", "line": [...]}, {"mark": "draw", "line": []} or None."""
    for line in LINES:
        a, b, c = (board[i] for i in line)
        if a and a == b == c:
            return {"mark": a, "line": list(line)}
    return None if "" in board else {"mark": "draw", "line": []}


class TicTacToe:
    min_players = 2

    def __init__(self):
        self.score = {"X": 0, "O": 0, "draw": 0}
        self.round = 0
        self.starter = "O"  # flipped by the first new_round: X starts round 1
        self.new_round()

    def new_round(self):
        self.board = [""] * 9
        self.starter = "O" if self.starter == "X" else "X"
        self.turn = self.starter
        self.result = None
        self.last = None
        self.round += 1

    def act(self, seat, action, body):
        if action == "move":
            self.move(MARKS[seat], body.get("cell"))
        elif action == "new-round":
            if not self.result and any(self.board):
                raise RoomError("Finish this round first.", 409)
            self.new_round()
        else:
            raise RoomError("Unknown action.", 404)

    def move(self, mark, cell):
        if self.result:
            raise RoomError("This round is over.", 409)
        if mark != self.turn:
            raise RoomError("It's not your turn.", 409)
        if not isinstance(cell, int) or isinstance(cell, bool) or not 0 <= cell < 9:
            raise RoomError("No such field.")
        if self.board[cell]:
            raise RoomError("This field is taken.", 409)
        self.board[cell] = mark
        self.last = cell
        self.result = winner(self.board)
        if self.result:
            self.score[self.result["mark"]] += 1
        else:
            self.turn = "O" if mark == "X" else "X"

    def snapshot(self):
        return {
            "board": self.board,
            "turn": self.turn,
            "starter": self.starter,
            "result": self.result,
            "last": self.last,
            "round": self.round,
            "score": self.score,
        }
