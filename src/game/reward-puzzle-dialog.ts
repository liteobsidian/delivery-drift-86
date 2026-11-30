import { createPuzzle, isPuzzleSolved, swapTiles } from "./reward-puzzle";

const artwork = new URL("../assets/ui/harbor-puzzle.webp", import.meta.url).href;

export function showRewardPuzzle(
  host: HTMLElement,
  round: number,
  reward: { name: string; color: string; earned: number; needed: number },
  onSolved: () => string,
  onClose: () => void,
): HTMLDialogElement {
  const board = createPuzzle(round);
  let selected = -1;
  let solved = false;
  const dialog = document.createElement("dialog");
  dialog.className = "reward-puzzle";
  dialog.setAttribute("aria-labelledby", "reward-puzzle-title");
  dialog.style.setProperty("--puzzle-art", `url("${artwork}")`);
  dialog.innerHTML = `
    <div class="reward-puzzle-stage">
      <div class="reward-puzzle-board" role="group" aria-label="Плитки пазла">
        ${board.map(() => `<button type="button" aria-pressed="false"></button>`).join("")}
      </div>
    </div>
    <div class="reward-puzzle-copy">
      <header><span>Чертёж AE86</span><h2 id="reward-puzzle-title">Ночной причал</h2></header>
      <div class="reward-puzzle-info">
        <p class="reward-puzzle-help">Выбери две плитки, чтобы поменять их местами.</p>
        <p class="reward-puzzle-feedback" role="status"></p>
        <div class="reward-puzzle-preview">
          <figure><img src="${artwork}" width="112" height="112" alt="Собранная картинка"><figcaption>Образец</figcaption></figure>
          <div class="reward-puzzle-prize">
            <i aria-hidden="true" style="--livery-color:${reward.color}"></i>
            <strong>${reward.name}</strong>
            <small>Фрагменты ${reward.earned} / ${reward.needed}</small>
          </div>
        </div>
      </div>
      <form method="dialog"><button type="submit">Позже</button></form>
    </div>`;
  const tiles = [...dialog.querySelectorAll<HTMLButtonElement>(".reward-puzzle-board button")];
  const feedback = dialog.querySelector<HTMLElement>(".reward-puzzle-feedback")!;
  const close = dialog.querySelector<HTMLButtonElement>("form button")!;
  const draw = () => tiles.forEach((button, index) => {
    const tile = board[index];
    button.style.backgroundPosition = `${(tile % 3) * 50}% ${Math.floor(tile / 3) * 50}%`;
    button.setAttribute("aria-label", `Плитка ${tile + 1}, место ${index + 1}`);
    button.setAttribute("aria-pressed", String(index === selected));
    button.disabled = solved;
  });
  for (const [index, button] of tiles.entries()) button.onclick = () => {
    if (selected < 0 || selected === index) {
      selected = selected === index ? -1 : index;
    } else {
      swapTiles(board, selected, index);
      selected = -1;
      if (isPuzzleSolved(board)) {
        solved = true;
        dialog.dataset.solved = "true";
        feedback.textContent = onSolved();
        close.textContent = "Готово";
        close.focus();
      }
    }
    draw();
  };
  dialog.addEventListener("close", () => { dialog.remove(); onClose(); }, { once: true });
  draw();
  host.append(dialog);
  dialog.showModal();
  return dialog;
}
