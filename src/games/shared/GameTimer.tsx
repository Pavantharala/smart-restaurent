import { Clock } from "lucide-react";

type GameTimerProps = {
  remainingSeconds: number;
};

export default function GameTimer({ remainingSeconds }: GameTimerProps) {
  const safeSeconds = Math.max(0, remainingSeconds);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  const isClosing = safeSeconds > 0 && safeSeconds <= 300;

  return (
    <div className={`gaming-inline-timer ${isClosing ? "is-closing" : ""}`}>
      <Clock size={16} />
      <span>
        Time Remaining: {minutes}:{seconds.toString().padStart(2, "0")}
      </span>
    </div>
  );
}
