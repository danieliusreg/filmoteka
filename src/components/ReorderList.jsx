import { useEffect, useRef, useState } from "react";
import { GripVertical, ArrowUp, ArrowDown } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { Poster } from "./Poster.jsx";
import { Button } from "./ui.jsx";

const move = (list, from, to) => {
  if (from === to || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/**
 * Manual reordering with three equivalent inputs:
 *   - drag the handle (mouse, pen or touch — pointer events),
 *   - ↑ / ↓ buttons on every row,
 *   - keyboard on the focused handle: ↑ ↓ move by one, Home / End to the ends.
 * Nothing is saved until the user presses Save.
 */
export function ReorderList({ ids, onSave, onCancel }) {
  const { t, movieMap } = useApp();
  const [order, setOrder] = useState(ids);
  const [dragging, setDragging] = useState(null); // id being dragged
  const [announce, setAnnounce] = useState("");
  const rows = useRef(new Map());
  const handles = useRef(new Map());
  const focusAfter = useRef(null);

  useEffect(() => {
    if (focusAfter.current) {
      handles.current.get(focusAfter.current)?.focus();
      focusAfter.current = null;
    }
  });

  const say = (id, pos) => setAnnounce(t("reorder.moved", { title: movieMap.get(id)?.title ?? "", n: pos + 1 }));

  const moveTo = (id, to, { focus = true } = {}) => {
    setOrder((list) => {
      const from = list.indexOf(id);
      const target = Math.max(0, Math.min(list.length - 1, to));
      if (from === target) return list;
      say(id, target);
      return move(list, from, target);
    });
    if (focus) focusAfter.current = id;
  };

  const onKeyDown = (e, id, index) => {
    const map = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: order.length - 1 };
    if (!(e.key in map)) return;
    e.preventDefault();
    moveTo(id, map[e.key]);
  };

  // ── Pointer drag (works for mouse and touch) ──
  const drag = useRef(null);
  const onPointerDown = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id, lastY: e.clientY };
    setDragging(id);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    d.lastY = e.clientY;
    // auto-scroll near the viewport edges
    const edge = 60;
    if (e.clientY < edge) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, 12);
    setOrder((list) => {
      const from = list.indexOf(d.id);
      let to = from;
      for (let i = 0; i < list.length; i++) {
        const el = rows.current.get(list[i]);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) {
          to = i > from ? i - 1 : i;
          break;
        }
        to = i;
      }
      return to === from ? list : move(list, from, to);
    });
  };
  const onPointerUp = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(null);
    setOrder((list) => {
      say(d.id, list.indexOf(d.id));
      return list;
    });
  };

  const changed = order.some((id, i) => id !== ids[i]);

  return (
    <div className="reorder">
      <div className="reorder__bar">
        <p className="muted small">{t("reorder.help")}</p>
        <div className="row-wrap">
          <Button onClick={onCancel}>{t("common.cancel")}</Button>
          <Button variant="primary" onClick={() => onSave(order)} disabled={!changed} data-testid="reorder-save">
            {t("reorder.save")}
          </Button>
        </div>
      </div>
      <p className="sr-only" aria-live="assertive">
        {announce}
      </p>
      <ol className="reorder__list" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} data-testid="reorder-list">
        {order.map((id, i) => {
          const m = movieMap.get(id);
          if (!m) return null;
          return (
            <li
              key={id}
              ref={(el) => (el ? rows.current.set(id, el) : rows.current.delete(id))}
              className={`reorder__row ${dragging === id ? "is-dragging" : ""}`}
            >
              <button
                type="button"
                className="reorder__handle"
                ref={(el) => (el ? handles.current.set(id, el) : handles.current.delete(id))}
                aria-label={t("reorder.handle", { title: m.title, n: i + 1 })}
                aria-roledescription={t("reorder.roledesc")}
                onKeyDown={(e) => onKeyDown(e, id, i)}
                onPointerDown={(e) => onPointerDown(e, id)}
                data-testid={`handle-${i + 1}`}
              >
                <GripVertical size={18} aria-hidden="true" />
              </button>
              <span className="rank-row__pos mono">{i + 1}</span>
              <Poster movie={m} size="w92" className="rank-row__poster" />
              <span className="reorder__title">
                <span className="rank-row__title">{m.title}</span>
                <span className="rank-row__year mono">{m.year ?? "—"}</span>
              </span>
              <span className="reorder__arrows">
                <button type="button" className="icon-btn" onClick={() => moveTo(id, i - 1, { focus: false })} disabled={i === 0} aria-label={t("reorder.up", { title: m.title })}>
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => moveTo(id, i + 1, { focus: false })}
                  disabled={i === order.length - 1}
                  aria-label={t("reorder.down", { title: m.title })}
                >
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
