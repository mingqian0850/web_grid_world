from __future__ import annotations

import argparse
import json
import random
import shutil
import struct
import zlib
from dataclasses import dataclass
from pathlib import Path


ACTIONS = ("up", "down", "left", "right")
DELTAS = {
    "up": (0, -1),
    "down": (0, 1),
    "left": (-1, 0),
    "right": (1, 0),
}


Color = tuple[int, int, int]
State = tuple[int, int]


@dataclass
class GridWorld:
    width: int
    height: int
    agent_x: int
    agent_y: int
    obstacles: set[State]

    @classmethod
    def create(cls, width: int, height: int) -> GridWorld:
        return cls(
            width=width,
            height=height,
            agent_x=width // 2,
            agent_y=height // 2,
            obstacles=set(),
        )

    def get_state(self) -> State:
        return self.agent_x, self.agent_y

    def set_agent_position(self, x: int, y: int) -> None:
        self.agent_x = min(max(x, 0), self.width - 1)
        self.agent_y = min(max(y, 0), self.height - 1)

    def set_random_agent_position(self, rng: random.Random) -> None:
        self.set_agent_position(rng.randrange(self.width), rng.randrange(self.height))

    def is_boundary_hit(self, state: State, action: str) -> bool:
        dx, dy = DELTAS[action]
        next_x = state[0] + dx
        next_y = state[1] + dy
        return next_x < 0 or next_x >= self.width or next_y < 0 or next_y >= self.height

    def step(self, action: str) -> dict[str, object]:
        state = self.get_state()
        dx, dy = DELTAS[action]
        next_x = state[0] + dx
        next_y = state[1] + dy
        hit_boundary = self.is_boundary_hit(state, action)
        hit_obstacle = not hit_boundary and (next_x, next_y) in self.obstacles

        if not hit_boundary and not hit_obstacle:
            self.set_agent_position(next_x, next_y)

        return {
            "state_next": self.get_state(),
            "hit_boundary": hit_boundary,
            "hit_obstacle": hit_obstacle,
        }


def png_chunk(kind: bytes, data: bytes) -> bytes:
    checksum = zlib.crc32(kind + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", checksum)


def encode_png_rgb(width: int, height: int, pixels: bytearray) -> bytes:
    raw_rows = bytearray()
    stride = width * 3

    for y in range(height):
        raw_rows.append(0)
        row_start = y * stride
        raw_rows.extend(pixels[row_start : row_start + stride])

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"".join(
        [
            b"\x89PNG\r\n\x1a\n",
            png_chunk(b"IHDR", header),
            png_chunk(b"IDAT", zlib.compress(bytes(raw_rows), level=1)),
            png_chunk(b"IEND", b""),
        ]
    )


def fill_rect(
    pixels: bytearray,
    image_size: int,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    color: Color,
) -> None:
    x0 = max(0, min(x0, image_size))
    y0 = max(0, min(y0, image_size))
    x1 = max(0, min(x1, image_size))
    y1 = max(0, min(y1, image_size))
    red, green, blue = color

    for y in range(y0, y1):
        row = y * image_size * 3
        for x in range(x0, x1):
            idx = row + x * 3
            pixels[idx] = red
            pixels[idx + 1] = green
            pixels[idx + 2] = blue


def cell_bounds(index: int, count: int, image_size: int) -> tuple[int, int]:
    return round(index * image_size / count), round((index + 1) * image_size / count)


def render_grid(world: GridWorld, image_size: int) -> bytes:
    background = (248, 250, 252)
    grid_line = (203, 213, 225)
    agent = (239, 68, 68)
    obstacle = (71, 85, 105)
    pixels = bytearray(background * (image_size * image_size))

    for obstacle_x, obstacle_y in world.obstacles:
        x0, x1 = cell_bounds(obstacle_x, world.width, image_size)
        y0, y1 = cell_bounds(obstacle_y, world.height, image_size)
        fill_rect(pixels, image_size, x0, y0, x1, y1, obstacle)

    x0, x1 = cell_bounds(world.agent_x, world.width, image_size)
    y0, y1 = cell_bounds(world.agent_y, world.height, image_size)
    fill_rect(pixels, image_size, x0, y0, x1, y1, agent)

    for x in range(world.width + 1):
        line_x = round(x * image_size / world.width)
        fill_rect(pixels, image_size, line_x, 0, line_x + 1, image_size, grid_line)

    for y in range(world.height + 1):
        line_y = round(y * image_size / world.height)
        fill_rect(pixels, image_size, 0, line_y, image_size, line_y + 1, grid_line)

    return encode_png_rgb(image_size, image_size, pixels)


def frame_path(episode_id: int, step_id: int) -> str:
    return f"frames/ep{episode_id:03d}_step{step_id:04d}.png"


def save_frame(world: GridWorld, output_dir: Path, image_size: int, episode_id: int, step_id: int) -> str:
    relative_path = frame_path(episode_id, step_id)
    frame_file = output_dir / relative_path
    frame_file.parent.mkdir(parents=True, exist_ok=True)
    frame_file.write_bytes(render_grid(world, image_size))
    return relative_path


def generate_random_policy_dataset(
    *,
    output_dir: Path,
    episodes: int,
    steps_per_episode: int,
    grid_width: int,
    grid_height: int,
    image_size: int,
    random_start: bool,
    rng: random.Random,
) -> list[dict[str, object]]:
    transitions: list[dict[str, object]] = []
    world = GridWorld.create(grid_width, grid_height)

    for episode_id in range(episodes):
        if random_start:
            world.set_random_agent_position(rng)
        else:
            world.set_agent_position(grid_width // 2, grid_height // 2)

        current_frame = save_frame(world, output_dir, image_size, episode_id, 0)

        for step_id in range(steps_per_episode):
            state_t = list(world.get_state())
            action = rng.choice(ACTIONS)
            result = world.step(action)
            next_frame = save_frame(world, output_dir, image_size, episode_id, step_id + 1)

            transitions.append(
                {
                    "episode_id": episode_id,
                    "step": step_id,
                    "obs_t_path": current_frame,
                    "action": action,
                    "obs_next_path": next_frame,
                    "state_t": state_t,
                    "state_next": list(result["state_next"]),
                    "hit_boundary": result["hit_boundary"],
                }
            )
            current_frame = next_frame

    return transitions


def append_boundary_dataset(
    *,
    output_dir: Path,
    transitions: list[dict[str, object]],
    start_episode_id: int,
    samples: int,
    grid_width: int,
    grid_height: int,
    image_size: int,
    rng: random.Random,
) -> None:
    world = GridWorld.create(grid_width, grid_height)

    for sample_id in range(samples):
        boundary_cases = [
            (0, rng.randrange(grid_height), "left"),
            (grid_width - 1, rng.randrange(grid_height), "right"),
            (rng.randrange(grid_width), 0, "up"),
            (rng.randrange(grid_width), grid_height - 1, "down"),
        ]

        for offset, (x, y, action) in enumerate(boundary_cases):
            episode_id = start_episode_id + sample_id * len(boundary_cases) + offset
            world.set_agent_position(x, y)
            current_frame = save_frame(world, output_dir, image_size, episode_id, 0)
            state_t = list(world.get_state())
            result = world.step(action)
            next_frame = save_frame(world, output_dir, image_size, episode_id, 1)

            transitions.append(
                {
                    "episode_id": episode_id,
                    "step": 0,
                    "obs_t_path": current_frame,
                    "action": action,
                    "obs_next_path": next_frame,
                    "state_t": state_t,
                    "state_next": list(result["state_next"]),
                    "hit_boundary": result["hit_boundary"],
                }
            )


def write_metadata(
    *,
    output_dir: Path,
    transitions: list[dict[str, object]],
    grid_width: int,
    grid_height: int,
    image_size: int,
    boundary_samples: int,
) -> None:
    payload = {
        "metadata": {
            "task": "grid_world_visual_world_model",
            "description": "Visual transition dataset for learning obs_t + action_t -> obs_next.",
            "grid_size": [grid_width, grid_height],
            "image_size": [image_size, image_size],
            "actions": list(ACTIONS),
            "record_type": "visual_transition",
            "state_format": "[x, y]",
            "observation_format": "png",
            "frame_dir": "frames",
            "note": "Hard-coded environment dynamics are used only for data generation.",
            "boundary_samples_per_side": boundary_samples,
        },
        "transitions": transitions,
    }

    (output_dir / "metadata.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate a Grid World visual transition dataset.")
    parser.add_argument("--output", default="dataset", type=Path, help="Output dataset directory.")
    parser.add_argument("--episodes", default=100, type=int, help="Number of random-policy episodes.")
    parser.add_argument("--steps", default=50, type=int, help="Steps per random-policy episode.")
    parser.add_argument("--grid-width", default=8, type=int, help="Grid width.")
    parser.add_argument("--grid-height", default=8, type=int, help="Grid height.")
    parser.add_argument("--image-size", default=128, type=int, help="Square PNG size in pixels.")
    parser.add_argument("--seed", default=0, type=int, help="Random seed.")
    parser.add_argument(
        "--fixed-start",
        action="store_true",
        help="Use center start for every random-policy episode instead of random starts.",
    )
    parser.add_argument(
        "--boundary-samples",
        default=0,
        type=int,
        help="Extra boundary samples per side. Each sample adds four boundary transitions.",
    )
    parser.add_argument("--overwrite", action="store_true", help="Overwrite output directory if it exists.")
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    if args.output.exists():
        if not args.overwrite:
            raise SystemExit(f"Output directory already exists: {args.output}. Use --overwrite to replace it.")
        shutil.rmtree(args.output)

    args.output.mkdir(parents=True, exist_ok=True)
    rng = random.Random(args.seed)

    transitions = generate_random_policy_dataset(
        output_dir=args.output,
        episodes=args.episodes,
        steps_per_episode=args.steps,
        grid_width=args.grid_width,
        grid_height=args.grid_height,
        image_size=args.image_size,
        random_start=not args.fixed_start,
        rng=rng,
    )

    if args.boundary_samples > 0:
        append_boundary_dataset(
            output_dir=args.output,
            transitions=transitions,
            start_episode_id=args.episodes,
            samples=args.boundary_samples,
            grid_width=args.grid_width,
            grid_height=args.grid_height,
            image_size=args.image_size,
            rng=rng,
        )

    write_metadata(
        output_dir=args.output,
        transitions=transitions,
        grid_width=args.grid_width,
        grid_height=args.grid_height,
        image_size=args.image_size,
        boundary_samples=args.boundary_samples,
    )

    frame_count = len(list((args.output / "frames").glob("*.png")))
    print(f"Dataset written to: {args.output}")
    print(f"Transitions: {len(transitions)}")
    print(f"Frames: {frame_count}")


if __name__ == "__main__":
    main()
