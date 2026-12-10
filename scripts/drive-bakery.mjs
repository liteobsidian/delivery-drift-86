/** Steer the stock car to the bakery with normal keyboard or touchscreen events. */
export async function driveBakery(page, touchMode = false) {
  await page.waitForFunction(() => window.__gameDebug?.seasonDrivingState()?.phase === "running");
  await page.evaluate(touchMode => {
    const debug = window.__gameDebug;
    const roads = debug.layoutSnapshot().roads;
    const path = id => roads.find(road => road.id === id).points;
    const { x, z } = debug.seasonDrivingState();
    const points = [
      { x, z },
      ...(touchMode ? [path("k-bakery-origin").at(-1), ...path("k-yard-turn").slice(1)] : path("k-avenue-signal").slice(1)),
      ...path("k-bakery-junction").slice(1),
      { x: -94, z: 111 },
    ];
    const lengths = points.map((point, index) => {
      const previous = points[index - 1];
      return previous ? Math.hypot(point.x - previous.x, point.z - previous.z) : 0;
    });
    let totalLength = 0;
    const cumulative = lengths.map(length => {
      totalLength += length;
      return totalLength;
    });
    const keys = new Set();
    function key(code, down) {
      if (keys.has(code) === down) return;
      if (down) keys.add(code);
      else keys.delete(code);
      window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, bubbles: true, cancelable: true }));
    }

    const pointer = (target, type, pointerId, clientX = 0) => {
      document.querySelector(target).dispatchEvent(new PointerEvent(type, { pointerId, pointerType: "touch", clientX, bubbles: true, cancelable: true }));
    };
    if (touchMode) pointer("#tc-wheel", "pointerdown", 10, 52);
    function pedal(selector, id, pressed) {
      const wasDown = keys.has(selector);
      if (wasDown === pressed) return;
      if (pressed) keys.add(selector);
      else keys.delete(selector);
      pointer(selector, pressed ? "pointerdown" : "pointerup", id);
    }
    let segment = 0;
    let lastSample = 0;
    window.trace = [];
    function steer(now) {
      const car = debug.seasonDrivingState();
      if (!car || car.phase !== "running") {
        if (touchMode) {
          pointer("#tc-wheel", "pointerup", 10);
          pedal("#tc-gas", 20, false);
          pedal("#tc-brake", 30, false);
        } else {
          for (const code of keys) key(code, false);
        }
        return;
      }
      const project = index => {
        const a = points[index];
        const b = points[index + 1];
        const length = lengths[index + 1];
        const t = ((car.x - a.x) * (b.x - a.x) + (car.z - a.z) * (b.z - a.z)) / (length * length);
        return Math.max(0, Math.min(1, t));
      };
      let t = project(segment);
      if (t >= 0.97 && segment < points.length - 2) {
        segment++;
        t = project(segment);
      }
      const progress = cumulative[segment] + t * lengths[segment + 1];
      const goalDist = totalLength - progress;
      const lookingAhead = progress + 4 + 0.38 * car.speed;
      let lookSegment = segment;
      while (lookSegment < points.length - 2 && cumulative[lookSegment + 1] < lookingAhead) lookSegment++;
      const u = Math.min(1, (lookingAhead - cumulative[lookSegment]) / lengths[lookSegment + 1]);
      const a = points[lookSegment];
      const b = points[lookSegment + 1];
      const target = { x: a.x + u * (b.x - a.x), z: a.z + u * (b.z - a.z) };
      const angle = Math.atan2(target.x - car.x, target.z - car.z) - car.heading;
      const error = Math.atan2(Math.sin(angle), Math.cos(angle));
      const maxSpeed = goalDist < 5 ? 2 : Math.max(5, 14 - 17 * Math.abs(error));
      const stop = goalDist < 1.6;
      if (touchMode) {
        const steer = Math.max(-1, Math.min(1, -error * 2.8));
        pointer("#tc-wheel", "pointermove", 10, 52 + (Math.abs(steer) > 0.02 ? Math.sign(steer) * 8 + steer * 44 : 0));
        pedal("#tc-gas", 20, !stop && car.speed < maxSpeed - 0.15);
        pedal("#tc-brake", 30, (stop && car.speed > 0.45) || car.speed > maxSpeed + 0.9);
      } else {
        key("ArrowLeft", error > 0.065 && goalDist > 1);
        key("ArrowRight", error < -0.065 && goalDist > 1);
        key("ArrowUp", !stop && car.speed < maxSpeed - 0.15);
        key("ArrowDown", (stop && car.speed > 0.45) || car.speed > maxSpeed + 0.9);
      }
      if (now - lastSample > 750) {
        window.trace.push({ ...car, segment, error, goalDist, target });
        lastSample = now;
      }
      requestAnimationFrame(steer);
    }
    requestAnimationFrame(steer);
  }, touchMode);
}
