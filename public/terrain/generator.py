
from perlin_noise import PerlinNoise


# ============================================================
# CONFIGURATION
# ============================================================

# Map
MAP_SIZE = 100
OUTPUT_FILE = "heightmap.txt"
DECIMAL_PLACES = 3

# Terrain height range
MIN_HEIGHT = 0.0
MAX_HEIGHT = 2.0

# Perlin noise
NOISE_SCALE = 4.0       # Number of broad noise variations across map
NOISE_OCTAVES = 4       # More octaves = finer terrain details
NOISE_PERSISTENCE = 0.5
NOISE_LACUNARITY = 2.0
NOISE_SEED = 42

# Square road
ROAD_OFFSET = 12        # Distance from map border to outer road edge
ROAD_WIDTH = 10         # Road thickness, extending inward

# Terrain blending
BLEND_WIDTH = 5         # Number of cells on either side of road


# ============================================================
# PERLIN NOISE GENERATION
# ============================================================

def generate_noise_map():
    # Initialize Perlin noise
    perlin = PerlinNoise(
        octaves=NOISE_OCTAVES,
        seed=NOISE_SEED
    )

    noise_map = []

    for y in range(MAP_SIZE):
        row = []

        for x in range(MAP_SIZE):
            # Normalized coordinates
            nx = x / MAP_SIZE
            ny = y / MAP_SIZE

            value = perlin([nx * NOISE_SCALE, ny * NOISE_SCALE])

            row.append(value)

        noise_map.append(row)

    # Normalize noise to [MIN_HEIGHT, MAX_HEIGHT]
    min_value = min(min(row) for row in noise_map)
    max_value = max(max(row) for row in noise_map)

    value_range = max_value - min_value

    if value_range == 0:
        raise ValueError("Perlin noise generated a constant heightmap.")

    for y in range(MAP_SIZE):
        for x in range(MAP_SIZE):
            normalized = (
                noise_map[y][x] - min_value
            ) / value_range

            noise_map[y][x] = (
                MIN_HEIGHT
                + normalized * (MAX_HEIGHT - MIN_HEIGHT)
            )

    return noise_map


# ============================================================
# ROAD GEOMETRY
# ============================================================

def get_road_bounds():
    outer_min = ROAD_OFFSET
    outer_max = MAP_SIZE - 1 - ROAD_OFFSET

    inner_min = outer_min + ROAD_WIDTH
    inner_max = outer_max - ROAD_WIDTH

    if inner_min > inner_max:
        raise ValueError("Road dimensions do not fit inside the map.")

    return outer_min, outer_max, inner_min, inner_max


def is_road_cell(x, y, bounds):
    outer_min, outer_max, inner_min, inner_max = bounds

    inside_outer_square = (
        outer_min <= x <= outer_max
        and outer_min <= y <= outer_max
    )

    inside_inner_square = (
        inner_min <= x <= inner_max
        and inner_min <= y <= inner_max
    )

    return inside_outer_square and not inside_inner_square


# ============================================================
# DISTANCE FROM ROAD
# ============================================================

def distance_from_road(x, y, bounds):
    outer_min, outer_max, inner_min, inner_max = bounds

    # Outside the outer square
    if (
        x < outer_min or x > outer_max
        or y < outer_min or y > outer_max
    ):
        dx = max(outer_min - x, 0, x - outer_max)
        dy = max(outer_min - y, 0, y - outer_max)

        # Chebyshev distance gives square-shaped blending
        return max(dx, dy)

    # Inside the inner square
    distances = [
        x - inner_min + 1,
        inner_max - x + 1,
        y - inner_min + 1,
        inner_max - y + 1
    ]

    return min(distances)


# ============================================================
# APPLY ROAD AND TERRAIN BLENDING
# ============================================================

def apply_road(noise_map):
    result = []
    bounds = get_road_bounds()

    for y in range(MAP_SIZE):
        row = []

        for x in range(MAP_SIZE):
            height = noise_map[y][x]

            # Road cells are completely flat
            if is_road_cell(x, y, bounds):
                row.append(0.0)
                continue

            distance = distance_from_road(x, y, bounds)

            # Blend terrain height linearly towards zero
            if distance <= BLEND_WIDTH:
                factor = distance / BLEND_WIDTH
                height *= factor

            row.append(height)

        result.append(row)

    return result


# ============================================================
# SAVE HEIGHTMAP
# ============================================================

def save_heightmap(heightmap):
    with open(OUTPUT_FILE, "w") as file:
        for row in heightmap:
            line = " ".join(
                f"{height:.{DECIMAL_PLACES}f}"
                for height in row
            )

            file.write(line + "\n")

    print(f"Heightmap saved: {OUTPUT_FILE}")
    print(f"Dimensions: {MAP_SIZE} x {MAP_SIZE}")


# ============================================================
# MAIN
# ============================================================

def main():
    print("Generating Perlin noise...")
    noise_map = generate_noise_map()

    print("Applying square road...")
    heightmap = apply_road(noise_map)

    print("Saving heightmap...")
    save_heightmap(heightmap)


if __name__ == "__main__":
    main()
