// Body of the recording function. record.sh prepends SCENARIO and OUT.
    const VIEW = { w: 1280, h: 720 };
    const SCALE = SCENARIO.scale ?? 1.6;
    const ZOOM_MS = 600;
    const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';
    const report = { captions: [], warnings: [] };
    const wait = (ms) => page.waitForTimeout(ms);
    let started = 0;

    // Styles and the caption are (re)installed on demand, so a full reload cannot lose them.
    const ensureUi = () =>
        page.evaluate((theme) => {
            if (!document.getElementById('demo-style')) {
                const style = document.createElement('style');
                style.id = 'demo-style';
                style.textContent = theme;
                document.head.append(style);
            }

            if (!document.getElementById('demo-caption')) {
                // A child of <html>, not <body>: the zoom transform on <body> never reaches it.
                const caption = document.createElement('div');
                caption.id = 'demo-caption';
                document.documentElement.append(caption);
            }
        }, THEME);

    const showCaption = async (text, success = false) => {
        await ensureUi();
        await page.evaluate(
            ([text, success]) => {
                const el = document.getElementById('demo-caption');

                if (text) {
                    el.textContent = text;
                    el.classList.toggle('success', success);
                }

                el.getBoundingClientRect();
                el.classList.toggle('show', Boolean(text));
            },
            [text, success],
        );
    };

    // Draws a padded rounded rectangle, a labelled arrow, and returns the area they cover.
    const annotate = async (locator, { side, label, pad = 8, length = 64 }) => {
        await ensureUi();
        const box = await locator.boundingBox(); // unzoomed here, so viewport = page coordinates

        return page.evaluate(
            ({ box, side, label, pad, length, view }) => {
                const NS = 'http://www.w3.org/2000/svg';
                const make = (tag, attrs, parent) => {
                    const el = document.createElementNS(NS, tag);

                    for (const [key, value] of Object.entries(attrs)) {
                        el.setAttribute(key, value);
                    }

                    parent.append(el);

                    return el;
                };

                // Inside <body>, so it is scaled and moved together with the target.
                const svg = make('svg', { id: 'demo-annotation', width: view.w, height: view.h }, document.body);

                const r = { x: box.x - pad, y: box.y - pad, w: box.width + pad * 2, h: box.height + pad * 2 };
                const frame = make(
                    'rect',
                    { x: r.x, y: r.y, width: r.w, height: r.h, class: 'demo-frame', pathLength: 1 },
                    svg,
                );

                // tip = arrow head next to the frame, tail = where the label starts
                const tag = make('g', {}, svg);
                const bg = make('rect', { class: 'demo-label-bg' }, tag);
                const text = make('text', { class: 'demo-label-text' }, tag);
                text.textContent = label;
                // Sized from the rendered text, so the theme may change the font size.
                const measured = text.getBBox();
                const w = measured.width + 20;
                const h = Math.max(28, Math.ceil(measured.height) + 8);
                const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
                const obstacles = [...document.querySelectorAll('a,button,input,select,textarea,label,h1,h2,h3,p,[role^="menuitem"]')]
                    .filter((el) => !el.contains(target) && !target?.contains(el))
                    .map((el) => el.getBoundingClientRect())
                    .filter((o) => o.width && o.height);
                const area = (p, q) =>
                    Math.max(0, Math.min(p.x + p.w, q.right) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.h, q.bottom) - Math.max(p.y, q.y));
                const place = (name) => {
                    const cy = r.y + r.h / 2;
                    const tip = {
                        right: { x: r.x + r.w + 4, y: cy },
                        left: { x: r.x - 4, y: cy },
                        bottom: { x: r.x + r.w * 0.35, y: r.y + r.h + 4 },
                        top: { x: r.x + r.w * 0.35, y: r.y - 4 },
                    }[name];
                    const tail = {
                        right: { x: tip.x + length, y: tip.y },
                        left: { x: tip.x - length, y: tip.y },
                        bottom: { x: tip.x - length * 0.6, y: tip.y + length },
                        top: { x: tip.x - length * 0.6, y: tip.y - length },
                    }[name];
                    const x = name === 'right' ? tail.x + 4 : name === 'left' ? tail.x - w - 4 : Math.max(8, Math.min(view.w - w - 8, tail.x - w / 2));
                    const y = name === 'bottom' ? tail.y + 4 : name === 'top' ? tail.y - h - 4 : tail.y - h / 2;
                    const arrow = { x: Math.min(tip.x, tail.x) - 2, y: Math.min(tip.y, tail.y) - 2, w: Math.abs(tip.x - tail.x) + 4, h: Math.abs(tip.y - tail.y) + 4 };
                    const outside = x < 8 || y < 8 || x + w > view.w - 8 || y + h > view.h - 8;
                    const covered = obstacles.reduce((sum, o) => sum + area({ x, y, w, h }, o) + area(arrow, o), 0);

                    return { name, tip, tail, x, y, covered, cost: covered + (outside ? 1e7 : 0) };
                };
                const candidates = (side ? [side] : ['right', 'bottom', 'left', 'top']).map(place);
                const best = candidates.find((c) => c.cost === 0) ?? candidates.sort((p, q) => p.cost - q.cost)[0];
                const { tip, tail, x, y } = best;

                const angle = Math.atan2(tip.y - tail.y, tip.x - tail.x);
                const point = (distance, spread) =>
                    `${tip.x - distance * Math.cos(angle + spread)},${tip.y - distance * Math.sin(angle + spread)}`;

                const line = make(
                    'line',
                    {
                        x1: tail.x,
                        y1: tail.y,
                        x2: tip.x - 8 * Math.cos(angle),
                        y2: tip.y - 8 * Math.sin(angle),
                        class: 'demo-line',
                        pathLength: 1,
                    },
                    svg,
                );
                const head = make('polygon', { points: `${tip.x},${tip.y} ${point(14, 0.48)} ${point(14, -0.48)}`, class: 'demo-head' }, svg);

                for (const [key, value] of Object.entries({ x, y, width: w, height: h })) {
                    bg.setAttribute(key, value);
                }

                svg.append(tag); // above the arrow
                text.setAttribute('x', x + 10);
                text.setAttribute('y', y + h / 2);

                const draw = (el, delay) => {
                    el.style.strokeDasharray = '1';
                    el.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 450, delay, easing: 'ease-out', fill: 'backwards' });
                };
                const fade = (el, delay) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, delay, fill: 'backwards' });
                draw(frame, 0);
                draw(line, 200);
                fade(line, 200);
                fade(head, 550);
                fade(tag, 250);

                const left = Math.min(r.x, x);
                const top = Math.min(r.y, y);

                return {
                    covered: best.covered,
                    x: left,
                    y: top,
                    width: Math.max(r.x + r.w, x + w) - left,
                    height: Math.max(r.y + r.h, y + h) - top,
                };
            },
            { box, side, label, pad, length, view: VIEW },
        );
    };

    const removeAnnotation = () =>
        page.evaluate(async () => {
            const svg = document.getElementById('demo-annotation');

            if (!svg) {
                return;
            }

            await svg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).finished;
            svg.remove();
        });

    // Centre `area` (unzoomed page coordinates), clamped so no blank edge ever shows.
    const zoomIn = (area) =>
        page.evaluate(
            ([area, s, ms, ease, view]) => {
                const clamp = (value, min) => Math.min(0, Math.max(min, value));
                const tx = clamp(view.w / 2 - s * (area.x + area.width / 2), view.w * (1 - s));
                const ty = clamp(view.h / 2 - s * (area.y + area.height / 2), view.h * (1 - s));
                const body = document.body;
                body.style.transformOrigin = '0 0';
                body.style.transition = `transform ${ms}ms ${ease}`;
                body.getBoundingClientRect();
                body.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
            },
            [area, SCALE, ZOOM_MS, EASE, VIEW],
        );

    const zoomOut = async () => {
        await page.evaluate(
            ([ms, ease]) => {
                document.body.style.transition = `transform ${ms}ms ${ease}`;
                document.body.style.transform = 'translate(0px, 0px) scale(1)';
            },
            [ZOOM_MS, EASE],
        );
        await wait(ZOOM_MS + 50);
    };

    // Every visible caption is also timed, for the subtitle file.
    const caption = async (step, success = false) => {
        const now = (Date.now() - started) / 1000;
        const last = report.captions.at(-1);

        if (last && last.end === null) {
            last.end = now;
        }

        if (step?.caption) {
            report.captions.push({ start: now, end: null, text: step.caption, speech: step.speech ?? step.caption });
        }

        await showCaption(step?.caption ?? null, success);
    };

    const find = ({ selector, role, name }) => (role ? page.getByRole(role, { name, exact: true }) : page.locator(selector));

    const check = async (step, locator) => {
        const problem = await locator.evaluate((target) => {
            // The <svg> itself spans the viewport, so compare each shape.
            const shapes = [...document.querySelectorAll('#demo-annotation > *')].map((el) => el.getBoundingClientRect());
            const box = document.querySelector('#demo-caption.show')?.getBoundingClientRect();
            const t = target.getBoundingClientRect();
            const hit = document.elementFromPoint(t.x + t.width / 2, t.y + t.height / 2);

            if (!(target === hit || target.contains(hit))) {
                return 'the target is covered or off screen';
            }

            return box && shapes.some((s) => s.left < box.right && s.right > box.left && s.top < box.bottom && s.bottom > box.top)
                ? 'the annotation overlaps the caption'
                : null;
        });

        if (problem) {
            report.warnings.push(`${step.caption ?? step.action}: ${problem}`);
        }
    };

    const mark = async (step, locator) => {
        const area = await annotate(locator, { side: step.side, label: step.note ?? '', length: 56 });

        if (area.covered > 0) {
            report.warnings.push(`${step.caption ?? step.action}: the arrow or label covers other UI; try another "side"`);
        }

        if (step.zoom) {
            await zoomIn(area);
        }
    };

    const clear = async (step) => {
        await removeAnnotation();

        if (step.zoom) {
            await zoomOut();
        }
    };

    const settle = async () => {
        await page.evaluate(() => document.fonts.ready);
        await wait(1200);
    };

    await page.context().clearCookies();
    await page.setViewportSize({ width: VIEW.w, height: VIEW.h });

    // Sign in before recording when the demo is about something else.
    if (SCENARIO.login) {
        await page.goto('http://localhost/login');
        await page.locator('#login').fill(SCENARIO.login.email);
        await page.locator('#password').fill(SCENARIO.login.password);
        await page.locator('[data-test="login-button"]').click();
        await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    }

    await page.goto(new URL(SCENARIO.start, 'http://localhost/').href);
    await page.evaluate(() => document.fonts.ready);
    await ensureUi();

    try {
        await page.screencast.start({ path: `${OUT}/video.webm`, size: { width: VIEW.w, height: VIEW.h } });
        started = Date.now();
        await wait(1500);

        for (const step of SCENARIO.steps) {
            if (step.action === 'finish') {
                await caption(step, true);
                await wait(step.hold ?? 3500);
                continue;
            }

            const locator = find(step.target);
            await locator.waitFor();
            await mark(step, locator);
            await caption(step);
            await wait(step.action === 'click' ? 2200 : 1400);

            if (step.action === 'fill') {
                await locator.click();
                await locator.pressSequentially(step.value, { delay: 85 });
                await wait(1100);
                await check(step, locator);
                await clear(step);
                await caption(null);
                await wait(800);
                continue;
            }

            await check(step, locator);

            // Zoom out before leaving the page, so the next one never appears magnified.
            if (step.waitForUrl) {
                await clear(step);
                await locator.click();
                await page.waitForURL(step.waitForUrl);
                await caption(null);
                await settle();
            } else {
                await locator.click();
                await wait(900);
                await clear(step);
                await caption(null);
            }
        }

        await caption(null);
    } finally {
        report.seconds = (Date.now() - started) / 1000;
        await page.screencast.stop();
        await page.evaluate(() => {
            for (const id of ['demo-annotation', 'demo-caption', 'demo-style']) {
                document.getElementById(id)?.remove();
            }

            for (const property of ['transform', 'transform-origin', 'transition']) {
                document.body.style.removeProperty(property);
            }
        });
    }

    return report;
