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
  const actions = element("div", "staging-profile-actions");
  const submit = element("button", "btn small primary", "Применить");
  submit.type = "submit";
  submit.setAttribute("form", "staging-profile-form");
  actions.append(submit, close);
  header.append(heading, actions);
  const body = element("div", "staging-profile-body");
  const form = element("form", "staging-profile-form");
  form.id = "staging-profile-form";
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
  const preview = element("details", "staging-profile-progress");
  const summary = element("summary");
  const progressNav = element("div", "staging-profile-progress-nav");
  const previous = element("button", "btn small", "←");
  const next = element("button", "btn small", "→");
  previous.type = next.type = "button";
  previous.setAttribute("aria-label", "Предыдущая страница заданий");
  next.setAttribute("aria-label", "Следующая страница заданий");
  const pageNumber = element("span");
  progressNav.append(previous, pageNumber, next);
  const city = element("article", "staging-profile-progress-page");
  city.setAttribute("aria-live", "polite");
  preview.append(summary, progressNav, city);
  let progressPage = 0;
  let progressPages: { chapter: string; missions: string }[] = [];
  const renderProgressPage = () => {
    const page = progressPages[progressPage];
    if (!page) return;
    city.replaceChildren(element("strong", "", page.chapter), element("p", "", page.missions));
    pageNumber.textContent = `${progressPage + 1} / ${progressPages.length}`;
    previous.disabled = progressPage === 0;
    next.disabled = progressPage === progressPages.length - 1;
  };
  previous.addEventListener("click", () => { progressPage--; renderProgressPage(); });
  next.addEventListener("click", () => { progressPage++; renderProgressPage(); });
  const showProgress = () => {
    const progress = stageProgress(stage.value);
    preview.hidden = !progress;
    if (!progress) return;
    summary.textContent = `Открытые главы: ${progress.chapter + 1} · Пройденные задания: ${progress.completed}`;
    const completed = STORY_MISSIONS.slice(0, progress.completed);
    progressPages = CHAPTERS.slice(0, progress.chapter + 1).flatMap(chapter => {
      const missions = completed.filter(mission => mission.cityId === chapter.cityId);
      const pages = [];
      for (let index = 0; index < missions.length; index += 3) {
        pages.push({ chapter: chapter.name,
          missions: missions.slice(index, index + 3).map(mission => `${mission.id} · ${mission.title}`).join("; ") });
      }
      return pages.length ? pages : [{ chapter: chapter.name, missions: "Задания ещё не пройдены." }];
    });
    progressPage = 0;
    renderProgressPage();
  };
  stage.addEventListener("change", showProgress);
  showProgress();

  const status = element("p", "staging-profile-status");
  status.setAttribute("role", "status");
  const sections = [
    { title: "Смена", fields: [
      labeled("stage", "Этап карьеры", stage), labeled("money", "Баланс, ₽", money),
      element("p", "", "Выбранный этап открывает предыдущие главы и отмечает пройденные задания."),
    ] },
    { title: "Гараж", fields: [labeled("car", "Текущая машина", selected), garage] },
    { title: "Прогресс", fields: [preview] },
  ].map(({ title, fields }, index) => {
    const page = element("section", "staging-profile-section");
    page.id = `staging-profile-section-${index}`;
    page.append(...fields);
    const button = element("button", "btn small", title);
    button.type = "button";
    button.setAttribute("aria-controls", page.id);
    button.addEventListener("click", () => showSection(index));
    return { button, page };
  });
  const tabs = element("div", "staging-profile-sections");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Разделы тестового профиля");
  const showSection = (index: number) => {
    sections.forEach(({ button, page }, position) => {
      button.setAttribute("aria-pressed", String(position === index));
      page.hidden = position !== index;
    });
    body.scrollTop = 0;
  };
  tabs.append(...sections.map(section => section.button));
  body.append(...sections.map(section => section.page));
  form.append(tabs, body, status);
  dialog.append(header, form);
  showSection(0);
  // Reveal any invalid field on a different section before the browser reports it.
  form.addEventListener("invalid", event => {
    const index = sections.findIndex(({ page }) => page.contains(event.target as Node));
    if (index >= 0) showSection(index);
  }, true);
  root.append(dialog);
  root.querySelector(".dh-header")?.append(opener);
  opener.addEventListener("click", () => {
    showSection(0);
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
    submit.disabled = true;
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
      submit.disabled = false;
    }
  };
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!form.inert) void save();
  });
}
