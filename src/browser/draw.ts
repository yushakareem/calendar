/** Paints a scene onto a 2D canvas context, in CSS pixels. */
import type { Label, MonthShape, Scene } from '../core/scene';
import { type Viewport, isOnScreen } from '../core/view';

const COLOURS = {
  background: '#eceef1',
  box: '#ffffff',
  title: '#1f2328',
  weekday: '#6e7681',
  day: '#1f2328',
  neighbourDay: '#b4bac2',
  today: '#2563eb',
  todayText: '#ffffff',
};
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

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

  for (const day of month.days) {
    if (!isOnScreen(day.rect, viewport)) continue;
    if (day.isToday) {
      const { rect } = day;
      context.fillStyle = COLOURS.today;
      context.beginPath();
      context.arc(rect.x + rect.width / 2, rect.y + rect.height / 2, Math.min(rect.width, rect.height) * 0.46, 0, 2 * Math.PI);
      context.fill();
    }
    const colour = day.isToday ? COLOURS.todayText : day.inMonth ? COLOURS.day : COLOURS.neighbourDay;
    drawLabel(context, day.label, colour, day.isToday ? 700 : 400);
  }
}

function drawLabel(context: CanvasRenderingContext2D, label: Label, colour: string, weight: number): void {
  context.fillStyle = colour;
  context.font = `${weight} ${label.size}px ${FONT}`;
  context.fillText(label.text, label.x, label.y);
}
