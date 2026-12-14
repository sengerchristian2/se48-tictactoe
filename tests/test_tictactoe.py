"""The rules on the server."""

import pytest

from rooms import RoomError
from tictactoe import TicTacToe, winner


def play(game, *cells):
    for cell in cells:
        game.move(game.turn, cell)


def test_winner():
    assert winner(["X", "X", "X", "", "", "", "", "", ""]) == {"mark": "X", "line": [0, 1, 2]}
    assert winner(["O", "", "", "", "O", "", "", "", "O"]) == {"mark": "O", "line": [0, 4, 8]}
    assert winner(["X", "O", "X", "X", "O", "O", "O", "X", "X"]) == {"mark": "draw", "line": []}
    assert winner([""] * 9) is None


def test_a_round():
    g = TicTacToe()
    assert (g.turn, g.round) == ("X", 1)
    play(g, 0, 3, 1, 4, 2)
    assert g.result == {"mark": "X", "line": [0, 1, 2]}
    assert g.score == {"X": 1, "O": 0, "draw": 0}
    with pytest.raises(RoomError, match="over"):
        g.move("O", 5)


def test_turns_and_fields_are_checked():
    g = TicTacToe()
    with pytest.raises(RoomError, match="not your turn"):
        g.act(1, "move", {"cell": 0})  # seat 1 = O, but X starts
    g.act(0, "move", {"cell": 4})
    with pytest.raises(RoomError, match="taken"):
        g.act(1, "move", {"cell": 4})
    for bad in (9, -1, "1", None, 1.5, True):
        with pytest.raises(RoomError):
            g.act(1, "move", {"cell": bad})
    with pytest.raises(RoomError):
        g.act(1, "cheat", {})


def test_new_round_alternates_starter_and_keeps_score():
    g = TicTacToe()
    with pytest.raises(RoomError, match="Finish"):
        g.move("X", 0) or g.act(0, "new-round", {})
    play(g, 3, 1, 4, 2)  # X: 0 (above), 1, 2 ... O: 3, 4
    g.act(1, "new-round", {})
    assert (g.round, g.turn, g.board) == (2, "O", [""] * 9)
    assert g.score["X"] == 1


def test_draw_counts():
    g = TicTacToe()
    play(g, 0, 1, 2, 4, 3, 5, 7, 6, 8)
    assert g.result["mark"] == "draw" and g.score["draw"] == 1


def test_snapshot_is_json():
    import json

    g = TicTacToe()
    g.move("X", 4)
    snap = json.loads(json.dumps(g.snapshot()))
    assert snap["board"][4] == "X" and snap["last"] == 4 and snap["turn"] == "O"
