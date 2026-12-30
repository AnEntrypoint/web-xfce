export const SEAT_FRAME_NAME = "freefall-desktop";

const seats = new Set();

export const seatFrame = (frame) => {
  frame.name = SEAT_FRAME_NAME;
  seats.add(frame);
  return frame;
};

export const seatFor = (source, origin, base = window.location.href) => {
  for (const frame of seats) {
    if (!frame.isConnected) seats.delete(frame);
    else if (frame.contentWindow === source && new URL(frame.src, base).origin === origin) return frame;
  }
  return null;
};
