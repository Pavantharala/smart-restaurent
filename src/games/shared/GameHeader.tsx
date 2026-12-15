import { Gamepad2, Users } from "lucide-react";

type GameHeaderProps = {
  title: string;
  description: string;
  category: "single-player" | "multiplayer";
};

export default function GameHeader({
  title,
  description,
  category,
}: GameHeaderProps) {
  return (
    <header className="gaming-header-card">
      <span className="gaming-header-pill">
        {category === "single-player" ? (
          <>
            <Gamepad2 size={13} />
            Single Player
          </>
        ) : (
          <>
            <Users size={13} />
            Multiplayer
          </>
        )}
      </span>

      <h1>{title}</h1>
      <p>{description}</p>
    </header>
  );
}
