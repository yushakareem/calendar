/** Paints a scene onto a 2D canvas context, in CSS pixels. */
import type { DayShape, Label, MonthShape, Scene } from '../core/scene';
import { type Viewport, isOnScreen } from '../core/view';
import { drawEvents } from './draw-events';
import { drawAllDayArea, drawHeading, drawHourLabels, drawHours, drawMore } from './draw-timeline';

const COLOURS = {
  background: '#eceef1',
  box: '#ffffff',
  title: '#1f2328',
  weekday: '#6e7681',
  day: '#1f2328',
  neighbourDay: '#b4bac2',
  today: '#2563eb',
  todayText: '#ffffff',
  border: '#e4e7eb',
};
export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

export function drawScene(context: CanvasRenderingContext2D, viewport: Viewport, scene: Scene): void {
  context.fillStyle = COLOURS.background;
  context.fillRect(0, 0, viewport.width, viewport.height);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  for (const month of scene.months) drawMonth(context, viewport, month);
}

function drawMonth(context: CanvasRenderingContext2D, viewport: Viewport, month: MonthShape): void {
  const { box } = month;
  context.fillStyle = COLOURS.box;
  context.beginPath();
  context.roundRect(box.x, box.y, box.width, box.height, box.width * 0.035);
  context.fill();

  drawLabel(context, month.title, COLOURS.title, 600);
  for (const weekday of month.weekdays) drawLabel(context, weekday, COLOURS.weekday, 500);

  drawCellBorders(context, month.days);

  for (const day of month.days) {
    if (!isOnScreen(day.rect, viewport) || day.numberOpacity === 0) continue;
    context.globalAlpha = day.numberOpacity;
    if (day.isToday) {
      const { x, y, radius } = day.marker;
      context.fillStyle = COLOURS.today;
      context.beginPath();
      context.arc(x, y, radius, 0, 2 * Math.PI);
      context.fill();
    }
    const colour = day.isToday ? COLOURS.todayText : day.inMonth ? COLOURS.day : COLOURS.neighbourDay;
    // Today's number is a little smaller, to sit inside its circle.
    const label = day.isToday ? { ...day.label, size: day.label.size * 0.85 } : day.label;
    drawLabel(context, label, colour, day.isToday ? 700 : 400);
    context.globalAlpha = 1;
  }

  for (const day of month.days) drawHours(context, day, viewport);
  drawEvents(context, month.events.filter((piece) => !piece.allDay), viewport);
  // Hours dragged up pass under the all-day events, which follow the date.
  for (const day of month.days) drawHourLabels(context, day, viewport);
  for (const day of month.days) drawAllDayArea(context, day, viewport);
  drawEvents(context, month.events.filter((piece) => piece.allDay), viewport);
  drawMore(context, month.more, viewport);
  for (const day of month.days) drawHeading(context, day, viewport);
}

/** One path for the whole grid, so that shared edges are not painted twice. */
function drawCellBorders(context: CanvasRenderingContext2D, days: DayShape[]): void {
  const first = days[0].rect;
  const last = days[days.length - 1].rect;
  const right = last.x + last.width;
  const bottom = last.y + last.height;
  context.strokeStyle = COLOURS.border;
  context.lineWidth = 1;
  context.beginPath();
  for (let column = 0; column <= 7; column++) {
    const x = first.x + column * first.width;
    context.moveTo(x, first.y);
    context.lineTo(x, bottom);
  }
  for (let week = 0; week <= 6; week++) {
    const y = first.y + week * first.height;
    context.moveTo(first.x, y);
    context.lineTo(right, y);
  }
  context.stroke();
}

function drawLabel(context: CanvasRenderingContext2D, label: Label, colour: string, weight: number): void {
  context.fillStyle = colour;
  context.font = `${weight} ${label.size}px ${FONT}`;
  context.fillText(label.text, label.x, label.y);
}
