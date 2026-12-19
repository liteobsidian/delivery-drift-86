import './index.css'
import "./night-workshop.css";
import "./landscape.css";
import "./paddock.css";
import "./event-select.css";
import "./race-result.css";
import "./player-hub.css";
import "./race-shell.css";
import "./reward-puzzle.css";
import "./season.css";
import "./dispatch.css";
import "./season-career.css";
import "./instruments.css";
import { startGame, stopGame } from "./game/boot";

const root = document.createElement("div");
root.id = "game-root";
root.dataset.release = import.meta.env.VITE_GAME_RELEASE;
const canvas = document.createElement("canvas");
canvas.id = "game-canvas";
const overlay = document.createElement("div");
overlay.id = "ui-overlay";
root.append(canvas, overlay);
document.getElementById("root")!.replaceChildren(root);
startGame(canvas);
if (import.meta.hot) import.meta.hot.dispose(stopGame);
