import type { SeasonProfile } from "../profile/model";
import type { SceneId, Speaker } from "../story/types";
import { projectJournal } from "../story/journal";
import { answered, messages } from "../story/messages";
import { homeArt, location as sceneLocation, portrait } from "../story/media";
import { resolveScene } from "../story/resolve";
import { isWrecked } from "../garage/commands";
import { button, element, optionalImage } from "./elements";
import { instrumentIcon as icon } from "./instruments";
import { timeLimitLabel, type projectHome } from "./models";

type Note = ReturnType<typeof projectJournal>[number];
type Home = ReturnType<typeof projectHome>;
export type Contact = Speaker | "invitation" | "order";
interface PhoneActions {
  selected?: Contact;
  select: (contact: Contact) => void;
  meet: (id: SceneId, archive: boolean) => void;
  answer: (id: SceneId, answer: number, done: (saved: SeasonProfile) => void) => void;
  travel: () => void;
  start: () => void;
}

const active = (note: Note) => note.state === "queued" || note.state === "inProgress";
const incoming = (note: Note) => messages[note.id];
const action = (label: string, run: () => void) => {
  const control = button({ label, primary: true, action: run });
  control.append(icon("right"));
  return control;
};

export function renderInbox(root: HTMLElement, profile: SeasonProfile, home: Home, port: PhoneActions) {
  const contacts = element("nav", "phone-contacts");
  contacts.setAttribute("aria-label", "Переписки и поездки");
  const thread = element("article", "phone-conversation");
  const entries = new Map<Contact, { tab: HTMLButtonElement; show: () => void }>();
  const invite = home.invitation;
  const mission = home.mission;
  const current = home.invitationScene ?? home.pendingScene?.id;
  const wrecked = isWrecked(profile.garage.ownedById[profile.garage.selectedCarId]?.body);
  const people = new Map<Speaker, Note[]>();
  for (const note of projectJournal(profile).reverse()) {
    const [sender] = incoming(note);
    if (!people.has(sender)) people.set(sender, []);
    people.get(sender)!.push(note);
  }

  root.className = "phone-inbox";
  root.replaceChildren(contacts, thread);
  function open(id: Contact) {
    port.select(id);
    for (const [key, { tab }] of entries) tab.setAttribute("aria-pressed", String(key === id));
    entries.get(id)!.show();
  }
  function entry(id: Contact, name: string, preview: string, marked: boolean, show: () => void) {
    const tab = button({ label: "", action: () => open(id) });
    tab.className = "phone-person";
    const avatar = element("span", "phone-avatar", name[0]);
    avatar.setAttribute("aria-hidden", "true");
    if (id === "order" || id === "invitation") {
      avatar.replaceChildren(icon(id === "invitation" ? "pin" : mission!.mission.family));
    } else {
      const photo = optionalImage(portrait(id), "");
      if (photo) {
        photo.loading = "lazy";
        avatar.append(photo);
      }
    }
    const label = element("span", "phone-contact");
    label.append(element("b", "", name), element("span", "", preview));
    tab.append(avatar, label);
    if (marked) {
      tab.classList.add("unread");
      tab.setAttribute("aria-label", name + ", новое сообщение. " + preview);
    }
    contacts.append(tab);
    entries.set(id, { tab, show });
  }
  function layout(name: string, subtitle: string, city?: string) {
    const panel = element("div", "phone-thread");
    const header = element("header", "phone-identity");
    header.append(element("h2", "", name), element("span", "", subtitle));
    const feed = element("div", "phone-feed");
    feed.setAttribute("aria-live", "polite");
    feed.tabIndex = 0;
    const foot = element("footer", "phone-actions");
    if (city) panel.style.setProperty("--district", `url("${city}")`);
    panel.append(header, feed, foot);
    thread.replaceChildren(panel);
    return { feed, foot };
  }

  if (invite) entry("invitation", invite.name, "Приглашение в клуб", home.canArrive, () => {
    const { feed, foot } = layout(invite.name, "Приглашение в клуб", homeArt(invite.id));
    const place = element("p", "phone-trip");
    place.append(icon("pin"), home.city.name, icon("right"), invite.name);
    feed.append(place);
    if (home.canArrive) {
      feed.append(element("p", "phone-bubble", "Тебя ждут на старте. Поедем?"));
      foot.append(action("Принять приглашение", port.travel));
    } else if (home.invitationScene) {
      const id = home.invitationScene;
      feed.append(element("p", "phone-bubble", "Приглашение можно принять после заключительной сцены текущего города."));
      foot.append(action("Закончить разговор", () => port.meet(id, false)));
    } else feed.append(element("p", "phone-bubble", "Глава скоро откроется. Пока можно брать заказы в своём городе."));
  });

  if (mission) {
    const { family, rules } = mission.mission;
    const delivery = "base" in rules;
    const name = delivery ? "Заказы" : "Гоночный клуб";
    entry("order", name, mission.title, false, () => {
      const { feed, foot } = layout(name, home.city.name, homeArt(home.city.id));
      const title = element("h3", "phone-order", mission.title);
      const metrics = element("div", "phone-trip");
      metrics.append(icon("time"), timeLimitLabel(mission), icon("wallet"), (delivery ? rules.base : rules.prize).toLocaleString("ru-RU") + " ₽");
      feed.append(title, metrics, element("p", "phone-bubble", mission.description));
      const label = delivery ? "К заказу" : family === "tandem" ? "К тандему" : "К спринту";
      foot.append(action(wrecked ? "В гараж" : label, port.start));
    });
  }

  for (const [sender, notes] of people) {
    const latest = notes.find(n => n.id === current) ?? notes.find(n => active(n) || n.decisionOpen) ?? notes[0];
    const unread = notes.some(n => n.state === "queued" && answered(profile, n.id) === undefined);
    const [, message, ...responses] = incoming(latest);
    const response = answered(profile, latest.id);
    entry(sender, sender, response === undefined ? message : responses[response][1], unread, () => {
      const { feed, foot } = layout(sender, latest.place, sceneLocation(latest.id).url);
      const scene = resolveScene(latest.id, profile)!;
      const photo = optionalImage(portrait(sender), "phone-portrait");
      if (photo) feed.before(photo);
      const addText = (note: Note, target: HTMLElement) => {
        const [, text, ...replies] = incoming(note);
        target.append(element("p", "phone-bubble", text));
        const answer = answered(profile, note.id);
        if (answer !== undefined) {
          target.append(element("p", "phone-bubble mine", replies[answer][0]), element("p", "phone-bubble", replies[answer][1]));
        }
      };
      const history = notes.filter(n => n !== latest);
      if (history.length) {
        const previous = element("details", "phone-history");
        previous.append(element("summary", "", "Раньше в чате"));
        const older = element("div", "phone-earlier");
        previous.append(older);
        previous.ontoggle = () => {
          if (!previous.open || older.childElementCount) return;
          for (const note of history.reverse()) {
            older.append(element("small", "", note.place));
            addText(note, older);
            const archive = !active(note);
            older.append(button({ label: note.title, action: () => port.meet(note.id, archive) }));
          }
        };
        feed.append(previous);
      }
      addText(latest, feed);
      const archive = !active(latest);
      const cta = action(archive ? (latest.decisionOpen ? "Выбрать ответ" : "Вспомнить встречу")
        : latest.state === "inProgress" ? "Продолжить разговор" : "Встретиться", () => port.meet(latest.id, archive));
      if (latest.state === "queued" && response === undefined) {
        const quick = element("div", "phone-replies");
        quick.setAttribute("role", "group");
        quick.setAttribute("aria-label", "Быстрый ответ");
        responses.forEach(([text], index) => {
          const send = button({ label: text, action: () => port.answer(latest.id, index, saved => {
            if (!thread.isConnected) return;
            renderInbox(root, saved, home, { ...port, selected: sender });
            root.querySelector<HTMLButtonElement>(".phone-actions button")?.focus({ preventScroll: true });
          }) });
          send.prepend(icon("chat"));
          quick.append(send);
        });
        feed.append(quick);
      }
      const title = element("h3", "phone-meet", scene.title);
      title.prepend(icon("pin"));
      foot.append(title, cta);
      if (response !== undefined) feed.scrollTop = feed.scrollHeight;
    });
  }
  const sender = current && messages[current][0];
  const initial = port.selected && entries.has(port.selected) ? port.selected
    : sender && entries.has(sender) ? sender : invite ? "invitation" : mission ? "order" : people.keys().next().value;
  if (initial) {
    open(initial);
    const tab = entries.get(initial)!.tab;
    if (tab.offsetTop + tab.offsetHeight > contacts.clientHeight) contacts.scrollTop = tab.offsetTop;
  }
}
