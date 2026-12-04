# Snek Volt

An electromagnetic circuit snake game written in Python with Pygame (`pygame-ce`), featuring custom magnetic polarity mechanics, overclock dash traces, phase relay portals, and EMP surge rings.

**Live demo:** <https://aariv.xyz/snek-volt/>

**Devpost submission:** [DEVPOST_SUBMISSION.md](DEVPOST_SUBMISSION.md)

![Snek Volt Gameplay](snek_volt_gameplay.png)

## Custom Gameplay Mechanics

1. **Magnetic Polarity Reversal (`SPACE`)** Switch the snake between Positive (`+`, Cyan) and Negative (`-`, Amber) charge at any time. Capacitor Orbs with the opposite polarity magnetically attract toward the snake head within a 3-tile radius and award `2x` voltage score.
2. **Overclock Dash & Conductive Traces (`SHIFT`)** Burn stored capacitor energy (`0-100%`) to sprint at `~1.75x` grid speed while laying down conductive green copper traces across the circuit board.
3. **Phase Relay Portals** Paired purple and magenta circuit vias teleport the snake across the board while preserving momentum and active charge polarity.
4. **EMP Surge Waves** Expanding electromagnetic ring hazards spawn when inductors overload; match their polarity to absorb them for `+20` bonus points or dodge them to protect your tail segments.

## Controls

- `WASD` or `Arrow Keys` Steer snake head
- `SPACE` Invert magnetic charge polarity (`+` / `-`)
- `LEFT SHIFT` / `RIGHT SHIFT` Hold for Overclock Dash (`~1.75x` speed)
- `R` Reboot circuit after a fault

## Run from Source

```bash
pip install -r requirements.txt
python main.py
```

For the browser build, open `index.html` or use the live demo linked above.

## Standalone Executables & Releases

A prebuilt standalone executable (`snek-volt-win64.exe`) is published on the [GitHub Releases](https://github.com/draarivpatel-ui/snek-volt/releases/tag/v1.0.0) page.

## Circuit Dynamics Lab (`volt-lab.js`)

The browser build ships a deterministic telemetry lab below the game canvas. It reimplements the same board rules (32x22 toroidal grid, 3-tile magnetic pull, `2x` opposite-polarity captures, `1.75x` overclock accumulator, phase relay momentum, EMP absorb-vs-damage) as a seeded simulator, then races five bot policies across multiple seeds and ticks:

- `naive-greedy`, `polarity-hunter`, `emp-absorber`, `portal-router`, `overclock-combo`
- Per-policy mean and best voltage score, survival rate, `2x` capture rate, EMP absorbs, portal hops and overclock trace length, plus an SVG score-per-tick chart and a field diagram.
- Audited exports: one cached SHA-256 digest-stamped brief feeds the on-page fingerprint, the JSON download, the CSV provenance header and the Markdown footer, with an interactive verify/tamper check.
- `#sv=` bookmark hash round-trips the seed, active policy, EMP cadence and grid preset.
- An in-page self-test runner reports 31 deterministic checks.

## Tests

```bash
npm test
```

455 tests pass (Node `node:test` runner): the existing DOM smoke suite plus the `tests/volt-lab.test.js` suite covering SHA-256 known-answer vectors, seeded determinism, every board mechanic, all five policies, the comparator matrix, digest parity across export surfaces, tamper detection, formula-safe CSV escaping, and hostile `#sv=` input rejection.
