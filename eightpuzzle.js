// eightpuzzle.js
//
// A constantly moving 8-puzzle, drawn on a 32 x 32 grid of pixels that look
// like the LEDs of a PIXOO-MAX display. Plain JavaScript, no build step.
//
// The program is in three parts, so the display can later be swapped for a
// real PIXOO-MAX:
//
//   1. the puzzle: positions, moves, and a table of each position's
//      distance from the solved position, used to scramble and to solve
//   2. the animation: the scrambling -> solving -> admiring cycle, which
//      draws each frame into a 32 x 32 RGB framebuffer
//   3. the display: shows the framebuffer on a canvas as LED pixels
//
// Only part 3 knows about the web page.

"use strict";

const EightPuzzle = (() => {

    //
    // Settings
    //

    const settings = {
        // a slide is drawn one pixel at a time; these are the milliseconds
        // a whole one-tile slide takes in each mode
        scramble_slide_millis: 180,
        solve_slide_millis: 1000,
        // pause after each move while solving, so each slide reads clearly
        solve_pause_millis: 150,
        // sliding tiles start slowly, speed up, and slow to a stop; false
        // slides them at a constant speed
        ease_slides: true,
        // a sliding tile glides smoothly by blending across neighbouring
        // pixels (see drawPosition); false moves it a whole pixel at a time,
        // which needs far fewer frames, e.g. for a display that can only
        // take a few frames a second
        blend_slides: true,
        // when a tile lands while solving, a small puff of dust drifts out
        // from around it, as if it had settled snugly into place; false
        // turns it off
        dust: true,
        // the same while scrambling, when tiles land every fraction of a
        // second
        dust_when_scrambling: false,
        dust_grains: 4,
        // how far, in pixels, each grain drifts out (picked at random in
        // this range); further looks like a bigger impact
        dust_min_distance: 1,
        dust_max_distance: 2.5,
        dust_millis: 1200,
        // how bright the dust gets, from 0 to 1
        dust_brightness: 0.5,
        // how much the dust takes the colors of the tiles, from 0 (plain
        // neutral grey) to 1 (the tiles' own colors; see makeDust)
        dust_tint: 0,
        // pauses between the modes
        before_solving_millis: 1200,
        admire_millis: 6000,
        // while admiring, the backs of the tiles fade away, leaving just the
        // digits on black, and fade back in just before scrambling starts
        backs_fade_out_millis: 1000,
        backs_fade_in_millis: 1000,
        // scrambling stops once the puzzle is at least this many moves from
        // solved (the most any position needs is 31); a new goal is picked
        // in this range for each scramble
        min_scramble_distance: 20,
        max_scramble_distance: 26,
        // a scramble gives up and starts solving after this many moves
        max_scramble_moves: 400,
    };

    //
    // Part 1: the puzzle
    //
    // A position is an array of 9 numbers, read left to right and top to
    // bottom; 1 to 8 are the tiles and 0 is the blank.
    //

    const solved = [1, 2, 3, 4, 5, 6, 7, 8, 0];
    const size = 3;

    // the cells a tile at cell i can slide to (orthogonally adjacent)
    const neighbours = Array.from({ length: 9 }, (_, i) => {
        const row = Math.floor(i / size);
        const col = i % size;
        const result = [];
        if (row > 0) result.push(i - size);
        if (row < size - 1) result.push(i + size);
        if (col > 0) result.push(i - 1);
        if (col < size - 1) result.push(i + 1);
        return result;
    });

    // the position after the tile at cell `from` slides into the blank
    const slide = (position, from) => {
        const next = [...position];
        const blank = next.indexOf(0);
        next[blank] = next[from];
        next[from] = 0;
        return next;
    };

    // each of the 9! orderings gets a unique number, its rank (Lehmer code)
    const factorial = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

    const rank = (position) => {
        let r = 0;
        for (let i = 0; i < 9; i++) {
            let smaller_after = 0;
            for (let j = i + 1; j < 9; j++) {
                if (position[j] < position[i]) smaller_after++;
            }
            r += smaller_after * factorial[8 - i];
        }
        return r;
    };

    const unrank = (r) => {
        const unused = [0, 1, 2, 3, 4, 5, 6, 7, 8];
        const position = [];
        for (let i = 0; i < 9; i++) {
            const f = factorial[8 - i];
            const k = Math.floor(r / f);
            r %= f;
            position.push(unused.splice(k, 1)[0]);
        }
        return position;
    };

    //
    // The distance (fewest moves) from every position to the solved one,
    // found by a breadth-first search outward from the solved position.
    // Only half of the 9! orderings can be reached; the rest stay at
    // `unreachable`. This takes a fraction of a second.
    //
    const unreachable = 255;

    const makeDistanceTable = () => {
        const distance = new Uint8Array(362880).fill(unreachable);
        const queue = new Int32Array(181440);
        let head = 0;
        let tail = 0;
        const start = rank(solved);
        distance[start] = 0;
        queue[tail++] = start;
        while (head < tail) {
            const r = queue[head++];
            const position = unrank(r);
            const blank = position.indexOf(0);
            for (const from of neighbours[blank]) {
                const next = rank(slide(position, from));
                if (distance[next] === unreachable) {
                    distance[next] = distance[r] + 1;
                    queue[tail++] = next;
                }
            }
        }
        return distance;
    };

    const distance_table = makeDistanceTable();
    const distanceToSolved = (position) => distance_table[rank(position)];

    const randomChoice = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const randomIntBetween = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));

    // a random move that doesn't undo the last one; last_blank is where
    // the blank was before the last move (or -1)
    const scrambleMove = (position, last_blank) => {
        const blank = position.indexOf(0);
        return randomChoice(neighbours[blank].filter((from) => from !== last_blank));
    };

    // a move that takes the position one step closer to solved; when
    // several do, one is picked at random so solves don't all look alike
    const solveMove = (position) => {
        const d = distanceToSolved(position);
        const blank = position.indexOf(0);
        return randomChoice(neighbours[blank].filter((from) => distanceToSolved(slide(position, from)) === d - 1));
    };

    //
    // Part 2: the animation, drawn into a 32 x 32 framebuffer
    //
    // The framebuffer holds 3 bytes (red, green, blue) per pixel, row by
    // row; 0, 0, 0 is an unlit pixel.
    //

    const width = 32;
    const height = 32;

    // each tile is 10 x 10 pixels, with a 1-pixel unlit gap between tiles:
    // 3 * 10 + 2 = 32
    const tile_size = 10;
    const tile_step = tile_size + 1;

    // one bright color per tile, so tiles can be followed as they move
    const tile_colors = [
        null,             // the blank
        [255, 60, 50],    // 1 red
        [255, 140, 0],    // 2 orange
        [255, 215, 0],    // 3 yellow
        [60, 220, 60],    // 4 green
        [0, 210, 210],    // 5 cyan
        [40, 110, 255],   // 6 blue
        [160, 80, 255],   // 7 purple
        [255, 80, 180],   // 8 pink
    ];

    // each tile is a dim version of its color, with its digit in the full
    // color; bright digits on dim tiles are easier to read on LEDs than
    // dark digits on bright tiles
    const tile_dimming = 0.3;

    // 5 x 7 digits
    const digits = {
        1: ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
        2: [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
        3: ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
        4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
        5: ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
        6: ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
        7: ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
        8: [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    };
    const digit_x = 3;  // where the digit goes in its tile
    const digit_y = 2;

    const makeFramebuffer = () => new Uint8Array(width * height * 3);

    const setPixel = (fb, x, y, color) => {
        if (x < 0 || x >= width || y < 0 || y >= height) return;
        const i = (y * width + x) * 3;
        fb[i] = color[0];
        fb[i + 1] = color[1];
        fb[i + 2] = color[2];
    };

    // add `weight` (0 to 1) of a color to a pixel, for blending
    const addPixel = (fb, x, y, color, weight) => {
        if (x < 0 || x >= width || y < 0 || y >= height) return;
        const i = (y * width + x) * 3;
        fb[i] = Math.min(255, fb[i] + Math.round(color[0] * weight));
        fb[i + 1] = Math.min(255, fb[i + 1] + Math.round(color[1] * weight));
        fb[i + 2] = Math.min(255, fb[i + 2] + Math.round(color[2] * weight));
    };

    const off = [0, 0, 0];

    // a tile with its top-left corner at pixel (x, y); its corner pixels
    // are left unlit to round it a little; `backing` (0 to 1) is how
    // brightly its back is lit, from unlit to its usual dimmed color.
    // With a `weight` below 1, the tile is added, that faintly, to what's
    // already there (see drawPosition).
    const drawTile = (fb, tile, x, y, backing = 1, weight = 1) => {
        const back = tile_colors[tile].map((c) => Math.round(c * tile_dimming * backing));
        const digit = digits[tile];
        const last = tile_size - 1;
        for (let dy = 0; dy < tile_size; dy++) {
            for (let dx = 0; dx < tile_size; dx++) {
                const corner = (dx === 0 || dx === last) && (dy === 0 || dy === last);
                const digit_row = digit[dy - digit_y];
                const in_digit = digit_row !== undefined && digit_row[dx - digit_x] === "#";
                const color = in_digit ? tile_colors[tile] : corner ? off : back;
                if (weight === 1) {
                    setPixel(fb, x + dx, y + dy, color);
                } else {
                    addPixel(fb, x + dx, y + dy, color, weight);
                }
            }
        }
    };

    //
    // how many pixels a sliding tile has moved, `progress` (0 to 1) of the
    // way through its slide, to the nearest 1/16 of a pixel (see
    // drawPosition for how part pixels are drawn), or the nearest whole
    // pixel if settings.blend_slides is false; unless settings.ease_slides
    // is false, it eases in and out, starting slowly,
    // speeding up, and slowing to a stop, like a real sliding tile; a
    // slide is only 11 pixels, so a strong (cubic) curve is used, or the
    // change in speed is hard to see
    //
    const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
    const slidPixels = (progress) => {
        const steps = settings.blend_slides ? 16 : 1;
        const eased = settings.ease_slides ? easeInOut(progress) : progress;
        return Math.round(eased * tile_step * steps) / steps;
    };

    const cellX = (cell) => (cell % size) * tile_step;
    const cellY = (cell) => Math.floor(cell / size) * tile_step;

    //
    // draw a position; if a tile is sliding, `move` says which cell it's
    // leaving and how far (0 to 1) it has gone; `backing` is passed on to
    // drawTile
    //
    // A tile partway between two pixels, e.g. 3.25 pixels along, is drawn
    // as a blend of the tile 3 pixels along (75%) and 4 pixels along
    // (25%), so it glides smoothly instead of jumping a pixel at a time.
    // Only the sliding tile is blended, and it only overlaps unlit pixels
    // (gaps and the blank cell), so the two copies can simply be added.
    //
    const drawPosition = (fb, position, move = null, backing = 1) => {
        fb.fill(0);
        position.forEach((tile, cell) => {
            if (tile === 0) return;
            const x = cellX(cell);
            const y = cellY(cell);
            if (move === null || cell !== move.from) {
                drawTile(fb, tile, x, y, backing);
                return;
            }
            const to = position.indexOf(0);
            const sx = Math.sign(cellX(to) - x);
            const sy = Math.sign(cellY(to) - y);
            const pixels = slidPixels(move.progress);
            const whole = Math.floor(pixels);
            const part = pixels - whole;
            drawTile(fb, tile, x + sx * whole, y + sy * whole, backing, 1 - part);
            if (part > 0) drawTile(fb, tile, x + sx * (whole + 1), y + sy * (whole + 1), backing, part);
        });
    };

    //
    // Dust: a small puff when a tile lands. Each grain starts in the
    // 1-pixel gap just outside the tile's leading edge, drifts outward (with a little
    // spread) for a pixel or two, slowing as it goes, and fades away. The
    // grains are a dim, dusty version of the tile's color (see
    // settings.dust_tint), and each is blended across the pixels around
    // it, so the puff looks soft rather than like sharp points of light. They're added on top of
    // whatever is underneath, so they can drift over neighbouring tiles.
    //
    const dust_grey = [160, 160, 160];

    // a puff for `tile`, which slid from cell `from` and landed in cell
    // `cell` of `position`; the dust comes from the tile's leading edge,
    // the one that stopped it. If another tile stopped it, half the grains
    // are this tile's color and half the other's; if the edge of the
    // puzzle did, they're all this tile's color.
    const makeDust = (position, tile, from, cell, now) => {
        const x0 = cellX(cell) - 1;        // the ring of pixels just outside
        const y0 = cellY(cell) - 1;        // the tile, 12 x 12
        const x1 = x0 + tile_size + 1;
        const y1 = y0 + tile_size + 1;
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        // the direction the tile moved: -1, 0, or 1 across and down
        const mx = Math.sign(cellX(cell) - cellX(from));
        const my = Math.sign(cellY(cell) - cellY(from));
        // the cell just past the landed tile, if it's on the board; the tile
        // there is the one that stopped it
        const stop_col = (cell % size) + mx;
        const stop_row = Math.floor(cell / size) + my;
        const stopped_by_tile = stop_col >= 0 && stop_col < size && stop_row >= 0 && stop_row < size;
        const stopper = stopped_by_tile ? position[stop_row * size + stop_col] : tile;
        const tint = settings.dust_tint;
        const dusty = (t) => dust_grey.map((c, i) => Math.round((1 - tint) * c + tint * tile_colors[t][i]));
        const colors = [dusty(tile), dusty(stopper)];
        // with an odd number of grains, the extra one is either color
        const odd_one = randomIntBetween(0, 1);
        // the ring's pixels that are on the display (a tile at the edge of
        // the display has part of its ring off it)
        const ring = [];
        for (let x = x0; x <= x1; x++) {
            for (let y = y0; y <= y1; y++) {
                const on_ring = x === x0 || x === x1 || y === y0 || y === y1;
                if (on_ring && x >= 0 && x < width && y >= 0 && y < height) ring.push([x, y]);
            }
        }
        // the ring pixels along the leading edge, in the gap the tile closed
        // up against
        const lead_x = mx === 1 ? x1 : x0;
        const lead_y = my === 1 ? y1 : y0;
        let starts = ring.filter(([x, y]) => (mx !== 0 && x === lead_x) || (my !== 0 && y === lead_y));
        // if the tile slid to the edge of the display, that gap is off the
        // display, so the dust squeezes out of the two leading corners
        if (starts.length === 0) {
            starts = ring.filter(([x, y]) => (mx !== 0 && Math.abs(x - lead_x) <= 2) || (my !== 0 && Math.abs(y - lead_y) <= 2));
        }
        const grains = [];
        for (let i = 0; i < settings.dust_grains; i++) {
            const [x, y] = randomChoice(starts);
            // outward from the tile's centre, spread a little
            const angle = Math.atan2(y - cy, x - cx) + (Math.random() - 0.5) * 0.8;
            const distance = settings.dust_min_distance
                + Math.random() * (settings.dust_max_distance - settings.dust_min_distance);
            const color = i === settings.dust_grains - 1 && i % 2 === 0 ? colors[odd_one] : colors[i % 2];
            grains.push({ x, y, dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance, color });
        }
        return { start: now, grains };
    };

    // add `weight` of a color at a point between pixels, shared among the
    // four pixels around it by how close it is to each
    const addSoftPixel = (fb, x, y, color, weight) => {
        const left = Math.floor(x);
        const top = Math.floor(y);
        const fx = x - left;
        const fy = y - top;
        addPixel(fb, left, top, color, weight * (1 - fx) * (1 - fy));
        addPixel(fb, left + 1, top, color, weight * fx * (1 - fy));
        addPixel(fb, left, top + 1, color, weight * (1 - fx) * fy);
        addPixel(fb, left + 1, top + 1, color, weight * fx * fy);
    };

    // draw a puff of dust as it is at time `now`
    const drawDust = (fb, puff, now) => {
        const age = (now - puff.start) / settings.dust_millis;
        if (age >= 1) return;
        // the grains drift out, slowing gently as they go (they start at
        // about the speed of a tile as it settles); the puff rises quickly
        // but softly to full brightness, then slowly fades
        const drifted = Math.sin(age * Math.PI / 2);
        const rise = Math.min(1, age / 0.15);
        const fade = Math.min(1, (1 - age) / 0.85);
        const brightness = settings.dust_brightness * Math.sin(rise * Math.PI / 2) * fade * fade;
        for (const grain of puff.grains) {
            addSoftPixel(fb, grain.x + grain.dx * drifted, grain.y + grain.dy * drifted, grain.color, brightness);
        }
    };

    //
    // The animation runs forever: scrambling -> solving -> admiring -> ...
    // Call update(now) with the time in milliseconds as often as you like;
    // it returns true when the picture has changed and should be redrawn
    // with draw(fb).
    //
    const makeAnimation = () => {
        let position = [...solved];
        let mode = "admiring";
        let wait_until = 0;          // pause until this time
        let move = null;             // { from, start, millis, progress }
        // where the blank was before the most recent move; sliding the tile
        // there back would undo that move
        let last_blank = -1;
        let scramble_goal = 0;
        let scramble_moves = 0;
        let last_drawn = "";
        let admire_start = -Infinity;
        let backing = 1;
        let dust = [];      // puffs of dust still drifting (they can overlap)
        let now_drawn = 0;  // the time of the latest update, for drawing dust

        const startScramble = () => {
            mode = "scrambling";
            scramble_moves = 0;
            scramble_goal = randomIntBetween(settings.min_scramble_distance, settings.max_scramble_distance);
        };

        const startMove = (from, now, millis) => {
            move = { from, start: now, millis, progress: 0 };
        };

        // pick the next move, or the next mode
        const next = (now) => {
            if (mode === "scrambling") {
                const d = distanceToSolved(position);
                if (d >= scramble_goal || scramble_moves >= settings.max_scramble_moves) {
                    mode = "solving";
                    wait_until = now + settings.before_solving_millis;
                    return;
                }
                scramble_moves++;
                startMove(scrambleMove(position, last_blank), now, settings.scramble_slide_millis);
            } else if (mode === "solving") {
                if (distanceToSolved(position) === 0) {
                    mode = "admiring";
                    admire_start = now;
                    wait_until = now + settings.admire_millis;
                    return;
                }
                startMove(solveMove(position), now, settings.solve_slide_millis);
            } else {
                startScramble();
            }
        };

        const update = (now) => {
            if (move !== null) {
                move.progress = Math.min(1, (now - move.start) / move.millis);
                // the dust starts as soon as the tile looks settled; an eased
                // slide spends its last moments creeping the final fraction of
                // a pixel, so waiting for the slide to end looks like a delay
                const eased = settings.ease_slides ? easeInOut(move.progress) : move.progress;
                const pixels_left = (1 - eased) * tile_step;
                const wants_dust = mode === "solving" ? settings.dust : settings.dust_when_scrambling;
                if (wants_dust && !move.dusted && pixels_left <= 0.25) {
                    move.dusted = true;
                    const to = position.indexOf(0);
                    dust.push(makeDust(position, position[move.from], move.from, to, now));
                }
                if (move.progress >= 1) {
                    last_blank = position.indexOf(0);
                    position = slide(position, move.from);
                    move = null;
                    if (mode === "solving") wait_until = now + settings.solve_pause_millis;
                }
            }
            if (move === null && now >= wait_until) next(now);

            // the backs of the tiles fade out as admiring starts, and back in
            // as it ends; the brightness goes in 20 steps, so the picture
            // isn't redrawn more often than it changes
            backing = 1;
            if (mode === "admiring") {
                const fading_out = 1 - (now - admire_start) / settings.backs_fade_out_millis;
                const fading_in = 1 - (wait_until - now) / settings.backs_fade_in_millis;
                const level = Math.min(1, Math.max(0, fading_out, fading_in));
                backing = Math.round(20 * level) / 20;
            }

            // dust is redrawn in 40 steps over its life
            now_drawn = now;
            dust = dust.filter((puff) => now - puff.start < settings.dust_millis);
            const dust_steps = dust.map((puff) => Math.floor(40 * (now - puff.start) / settings.dust_millis));

            // only redraw when a tile has moved by a whole pixel, the backs'
            // brightness has changed, or the dust has drifted or faded
            const key = position.join("") + (move === null ? "" : `/${move.from}/${slidPixels(move.progress)}`)
                + `/${backing}/${dust_steps.join(",")}`;
            const changed = key !== last_drawn;
            last_drawn = key;
            return changed;
        };

        const draw = (fb) => {
            drawPosition(fb, position, move, backing);
            for (const puff of dust) drawDust(fb, puff, now_drawn);
        };

        return {
            update,
            draw,
            mode: () => mode,
            position: () => [...position],
            distance: () => distanceToSolved(position),
        };
    };

    //
    // Part 3: show a framebuffer on a canvas, each pixel drawn as a square
    // LED with a thin dark grid between them, like the PIXOO-MAX
    //
    const makeCanvasDisplay = (canvas, led_size = 20) => {
        canvas.width = width * led_size;
        canvas.height = height * led_size;
        const context = canvas.getContext("2d");
        const gap = Math.max(1, Math.round(led_size * 0.12));
        const radius = led_size * 0.15;
        // an LED that is off is dark grey, not black, and a lit one is drawn
        // on top of that grey, so a very dim LED never looks darker than one
        // that's off
        const unlit = 22;
        const lit = (c) => Math.round(unlit + c * (255 - unlit) / 255);

        const show = (fb) => {
            context.fillStyle = "#000";
            context.fillRect(0, 0, canvas.width, canvas.height);
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const i = (y * width + x) * 3;
                    const r = fb[i], g = fb[i + 1], b = fb[i + 2];
                    context.fillStyle = `rgb(${lit(r)}, ${lit(g)}, ${lit(b)})`;
                    context.beginPath();
                    context.roundRect(x * led_size + gap / 2, y * led_size + gap / 2,
                        led_size - gap, led_size - gap, radius);
                    context.fill();
                }
            }
        };

        return { show };
    };

    return {
        settings,
        solved,
        slide,
        neighbours,
        rank,
        unrank,
        distanceToSolved,
        distance_table,
        unreachable,
        width,
        height,
        makeFramebuffer,
        makeAnimation,
        makeCanvasDisplay,
    };
})();
