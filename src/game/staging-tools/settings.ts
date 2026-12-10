import { stagingBase } from "../../staging";
import { CARS } from "../config";
import { CAR_CATALOG, STARTER_CAR_ID } from "../garage/catalog";
import { CHAPTERS, STORY_MISSIONS } from "../missions/content/manifest";
import { balance } from "../profile/model";
import type { ProfileStore } from "../storage";
import { element } from "../ui/elements";
import { applyProfileStage, currentStage, stageOptions, stageProgress } from "./profile-stage";
import "./settings.css";

export function extendSettings(root: HTMLElement, store: ProfileStore): void {
  if (!stagingBase || !document.querySelector('meta[name="delivery-drift-staging-profile-tools"][content="1"]')) return;
  const snapshot = store.snapshot;
  const opener = element("button", "btn small staging-profile-trigger", "Админ-панель");
  opener.type = "button";
  opener.setAttribute("aria-haspopup", "dialog");
  const dialog = element("dialog", "staging-profile-tools");
  const heading = element("h3", "", "Управление тестовым профилем");
  heading.id = "staging-profile-title";
  dialog.setAttribute("aria-labelledby", heading.id);
  const close = element("button", "btn small", "Закрыть");
  close.type = "button";
  const header = element("header", "staging-profile-header");
  header.append(heading, close);
  const body = element("div", "staging-profile-body");
  const form = element("form", "staging-profile-form");
  const stage = element("select");
  for (const group of stageOptions) {
    const city = element("optgroup");
    city.label = group.title;
    for (const row of group.options) {
      const option = element("option", "", row.title);
      option.value = row.id;
      city.append(option);
    }
    stage.append(city);
  }
  stage.value = currentStage(snapshot);

  const money = element("input");
  money.type = "number";
  money.min = "0";
  money.max = String(Number.MAX_SAFE_INTEGER);
  money.required = true;
  money.value = String(balance(snapshot.wallet));

  const garage = element("fieldset", "staging-profile-garage");
  garage.append(element("legend", "", "Машины в гараже"));
  const selected = element("select");
  const vehicles = CAR_CATALOG.map(car => {
    const text = CARS.find(item => item.glb === car.id)?.name ?? car.id;
    const input = element("input");
    input.type = "checkbox";
    input.checked = !!snapshot.garage.ownedById[car.id];
    input.disabled = car.id === STARTER_CAR_ID;
    const field = element("label", "", text);
    field.prepend(input);
    garage.append(field);
    const option = element("option", "", text);
    option.value = car.id;
    option.disabled = !input.checked;
    selected.append(option);
    input.addEventListener("change", () => {
      option.disabled = !input.checked;
      if (option.disabled && selected.value === car.id) selected.value = STARTER_CAR_ID;
    });
    return { id: car.id, input };
  });
  selected.value = snapshot.garage.selectedCarId;

  const labeled = (key: string, name: string, input: HTMLInputElement | HTMLSelectElement) => {
    const field = element("div", "staging-profile-field");
    input.id = `staging-profile-${key}`;
    const label = element("label", "", name);
    label.htmlFor = input.id;
    field.append(label, input);
    return field;
  };
  const submit = element("button", "btn small", "Сохранить и перезапустить");
  submit.type = "submit";
  const preview = element("details", "staging-profile-progress");
  const summary = element("summary");
  const openCities = element("ul");
  preview.append(summary, openCities);
  const showProgress = () => {
    const progress = stageProgress(stage.value);
    openCities.replaceChildren();
    if (!progress) {
      preview.hidden = true;
      return;
    }
    preview.hidden = false;
    summary.textContent = `Открытые главы: ${progress.chapter + 1} · Пройденные задания: ${progress.completed}`;
    const completed = STORY_MISSIONS.slice(0, progress.completed);
    for (const chapter of CHAPTERS.slice(0, progress.chapter + 1)) {
      const row = element("li");
      row.append(element("strong", "", chapter.name));
      const missions = completed.filter(mission => mission.cityId === chapter.cityId);
      row.append(element("p", "", missions.map(mission => `${mission.id} · ${mission.title}`).join("; ") || "Задания ещё не пройдены."));
      openCities.append(row);
    }
  };
  stage.addEventListener("change", showProgress);
  showProgress();

  const status = element("p", "staging-profile-status");
  status.setAttribute("role", "status");
  form.append(
    element("p", "", "Выбранный этап открывает предыдущие главы и отмечает пройденные задания."),
    labeled("stage", "Этап карьеры", stage), preview, labeled("money", "Баланс, ₽", money),
    garage, labeled("car", "Текущая машина", selected), submit,
  );
  body.append(form, status);
  dialog.append(header, body);
  root.append(dialog);
  root.querySelector(".dh-header")?.append(opener);
  opener.addEventListener("click", () => {
    dialog.showModal();
    stage.focus();
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => opener.focus());
  dialog.addEventListener("cancel", event => {
    if (form.inert) event.preventDefault();
  });

  const save = async () => {
    const fields = {
      stage: stage.value,
      rub: money.valueAsNumber,
      cars: vehicles.filter(({ input }) => input.checked).map(({ id }) => id),
      selected: selected.value,
    };
    form.inert = true;
    close.disabled = true;
    try {
      if (await store.flush() === "saved") {
        const { revision, profileId } = store.snapshot;
        const result = await store.repository.updateProfile(revision,
          profile => applyProfileStage(profile, fields), profileId, { requireIdle: true });
        if (result.kind === "saved") {
          store.acceptSnapshot(result.snapshot);
          window.location.reload();
          return;
        }
        status.textContent = result.kind === "conflict"
          ? "Профиль изменился или заезд ещё открыт. Заверши заезд или перезагрузи страницу."
          : "Не удалось сохранить профиль. Проверь этап, баланс и выбранную машину.";
      } else {
        status.textContent = "Не удалось сохранить изменения. Перезагрузи страницу.";
      }
    } finally {
      form.inert = false;
      close.disabled = false;
    }
  };
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!form.inert) void save();
  });
}
