/** Paints what close-up detail adds: the hours, the date heading and "+N more". */
import type { MoreLabel } from '../core/event-layout';
import type { DayShape } from '../core/scene';
import { type Viewport, isOnScreen } from '../core/view';
import { FONT } from './draw';

const COLOURS = {
  line: '#e4e7eb',
  hour: '#6e7681',
  more: '#4b5563',
  heading: '#ffffff',
  date: '#1f2328',
  today: '#2563eb',
};

/** The hour lines, under the events. */
export function drawHours(context: CanvasRenderingContext2D, { rect, timeline }: DayShape, viewport: Viewport): void {
  if (!timeline || !isOnScreen(rect, viewport)) return;
  const { left, width, gutter, opacity, hours } = timeline;
  context.save();
  context.globalAlpha = opacity;
  context.lineWidth = 1;
  context.strokeStyle = COLOURS.line;
  context.beginPath();
  for (const hour of hours) {
    context.moveTo(left + gutter, hour.y);
    context.lineTo(left + width, hour.y);
  }
  context.stroke();
  context.restore();
}

/** The hour labels, over any event that has been dragged under them. */
export function drawHourLabels(context: CanvasRenderingContext2D, { rect, timeline }: DayShape, viewport: Viewport): void {
  if (!timeline || !isOnScreen(rect, viewport)) return;
  const { gutter, labelLeft, shownFrom, opacity, hours } = timeline;
  context.save();
  context.globalAlpha = opacity;
  context.fillStyle = COLOURS.heading;
  context.fillRect(labelLeft, shownFrom, gutter - 1, rect.y + rect.height - shownFrom - 1);
  context.textAlign = 'right';
  context.textBaseline = 'top';
  context.font = `500 11px ${FONT}`;
  context.fillStyle = COLOURS.hour;
  for (const hour of hours) {
    if (hour.y < shownFrom - 1) continue;
    context.globalAlpha = opacity * hour.opacity;
    context.fillText(hour.text, labelLeft + gutter - 6, hour.y + 1);
  }
  context.restore();
}

export function drawMore(context: CanvasRenderingContext2D, labels: MoreLabel[], viewport: Viewport): void {
  context.save();
  context.textAlign = 'left';
  context.fillStyle = COLOURS.more;
  for (const { rect, text, size, textOpacity, opacity } of labels) {
    if (!isOnScreen(rect, viewport)) continue;
    const middle = rect.y + rect.height / 2;
    const x = Math.max(rect.x, Math.min(4, rect.x + rect.width - 60)) + rect.height * 0.2;
    if (textOpacity < 1) {
      // Too small for words: three dots say that there is more.
      const radius = Math.max(rect.height * 0.22, 0.7);
      context.globalAlpha = opacity * (1 - textOpacity);
      context.beginPath();
      for (let dot = 0; dot < 3; dot++) {
        const centre = rect.x + radius + dot * radius * 3;
        context.moveTo(centre + radius, middle);
        context.arc(centre, middle, radius, 0, 2 * Math.PI);
      }
      context.fill();
    }
    if (textOpacity > 0) {
      context.globalAlpha = opacity * textOpacity;
      context.font = `600 ${size}px ${FONT}`;
      context.fillText(text, x, middle);
    }
  }
  context.restore();
}

/** The ground of the all-day events, where hours have been dragged up under them. */
export function drawAllDayArea(context: CanvasRenderingContext2D, { timeline, heading }: DayShape, viewport: Viewport): void {
  if (!timeline || !heading || timeline.shownFrom - timeline.top < 1 || !isOnScreen(heading.rect, viewport)) return;
  const { x, y, width } = heading.rect;
  context.save();
  context.globalAlpha = timeline.opacity;
  context.fillStyle = COLOURS.heading;
  context.fillRect(x, y, width, timeline.shownFrom - y);
  context.fillStyle = COLOURS.line;
  context.fillRect(x, timeline.shownFrom - 1, width, 1);
  context.restore();
}

/** The full date, over whatever has been dragged under it. */
export function drawHeading(context: CanvasRenderingContext2D, { heading, isToday }: DayShape, viewport: Viewport): void {
  if (!heading || !isOnScreen(heading.rect, viewport)) return;
  const { rect, label, opacity } = heading;
  context.save();
  context.globalAlpha = opacity;
  context.fillStyle = COLOURS.heading;
  context.fillRect(rect.x, rect.y, rect.width, rect.height);
  // A date wider than what is left of its day is cut, not spilt onto the next.
  context.beginPath();
  context.rect(rect.x, rect.y, rect.width, rect.height);
  context.clip();
  context.fillStyle = isToday ? COLOURS.today : COLOURS.date;
  context.font = `600 ${label.size}px ${FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label.text, label.x, label.y);
  context.restore();
}
