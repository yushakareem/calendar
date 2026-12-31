/** Paints event pieces. Text is shortened to its piece here, where it can be measured. */
import type { EventPiece, PieceText } from '../core/event-layout';
import type { EventColour } from '../core/events';
import { type Viewport, isOnScreen } from '../core/view';
import { FONT } from './draw';

/** All dark enough to carry white text. */
const FILLS: Record<EventColour, string> = {
  blue: '#1d4ed8',
  red: '#b91c1c',
  orange: '#b45309',
  green: '#15803d',
  purple: '#7e22ce',
  grey: '#4b5563',
};

export function drawEvents(context: CanvasRenderingContext2D, pieces: EventPiece[], viewport: Viewport): void {
  context.save();
  context.textAlign = 'left';
  for (const piece of pieces) {
    if (!isOnScreen(piece.rect, viewport)) continue;
    const { x, y, width, height } = piece.rect;
    const { opacity = 1 } = piece;
    context.globalAlpha = opacity;
    // Only a real start or end is rounded; a bar that goes on is cut square.
    const radius = Math.min(height * 0.25, 4);
    const left = piece.continuesBefore ? 0 : radius;
    const right = piece.continuesAfter ? 0 : radius;
    context.fillStyle = FILLS[piece.colour];
    context.beginPath();
    context.roundRect(x, y, width, height, [left, right, right, left]);
    context.fill();

    if (piece.title) drawText(context, piece.title, x + width - piece.title.x, 600, opacity);
    if (piece.detail) drawText(context, piece.detail, x + width - piece.detail.x, 400, opacity);
  }
  context.restore();
}

function drawText(
  context: CanvasRenderingContext2D,
  text: PieceText,
  room: number,
  weight: number,
  opacity: number,
): void {
  context.font = `${weight} ${text.size}px ${FONT}`;
  context.globalAlpha = opacity * text.opacity;
  context.fillStyle = '#ffffff';
  context.fillText(shorten(context, text.text, room), text.x, text.y);
}

/** The text, or as much of it as fits in `room` followed by an ellipsis. */
function shorten(context: CanvasRenderingContext2D, text: string, room: number): string {
  if (context.measureText(text).width <= room) return text;
  const characters = Array.from(text);
  let fits = 0;
  let over = characters.length;
  while (over - fits > 1) {
    const middle = (fits + over) >> 1;
    if (context.measureText(`${characters.slice(0, middle).join('')}…`).width <= room) fits = middle;
    else over = middle;
  }
  return fits ? `${characters.slice(0, fits).join('')}…` : '';
}
