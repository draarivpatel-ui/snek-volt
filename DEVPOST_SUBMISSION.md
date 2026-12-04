# Snek Volt - Devpost Submission

## Elevator pitch

Snek Volt reinvents snake as an electromagnetic circuit game: flip charge polarity to pull capacitor orbs, burn overclock charge to lay conductive traces, route through relay portals, and survive expanding EMP rings. Below the arcade board, a deterministic Circuit Dynamics Lab races five bot policies and seals the results with SHA-256.

## Links

- Live demo: <https://aariv.xyz/snek-volt/>
- Repository: <https://github.com/draarivpatel-ui/snek-volt>

## 60-second judge demo script

- **0:00-0:08** Open the live demo and press **Energise board** on the overlay. Point out the real HUD: **Score**, **Best at 16 MHz**, **Length**, polarity state, and the **Overclock charge** meter.
- **0:08-0:20** Steer with the on-screen direction pad or arrow keys. Press **Polarity** or Space to flip between Positive and Negative; opposite-charge capacitor orbs are pulled in within three tiles and pay double voltage.
- **0:20-0:30** Hold **Overclock** or Shift to sprint at the documented approximately 1.75x grid rate while leaving conductive traces. Point to the charge meter draining and the simulated **Rail voltage** oscilloscope reacting with ripple.
- **0:30-0:38** Mention the board hazards visible in play: paired phase relay portals preserve momentum and polarity, while EMP surge rings can either cost tail segments or pay a bonus when the snake polarity matches the ring.
- **0:38-0:48** Scroll to **Circuit Dynamics Lab**. Keep seed `7`, board **Standard 32 x 22**, and EMP cadence **45% stock**, then press **Run comparison**. The table compares **Naive Greedy**, **Polarity Hunter**, **EMP Absorber**, **Portal Router**, and **Overclock Combo** across mean score, survival, captures, 2x rate, EMP absorbs, portals, and traces.
- **0:48-1:00** Select a policy row to update the capture and EMP field diagram, then inspect the score-per-tick chart. Finish with **Verify brief**, **Tamper demo**, and **Run self-tests**, showing that the exported telemetry brief is digest-checked rather than decorative.

## Inspiration

Classic snake is simple enough for anyone to understand in seconds, which makes it a strong chassis for experimenting with systems design. Snek Volt asks what happens when movement, scoring, hazards, and routing all obey one themed rule set: charge, current, relays, surges, and a fragile power rail.

## What it does

- Runs a browser arcade board plus a Python/Pygame companion implementation.
- Adds magnetic polarity reversal, opposite-charge orb attraction, double-score captures, and overclock dash traces.
- Includes paired relay portals, expanding EMP hazards, a simulated rail-voltage oscilloscope, sound and character-key switches, pause, restart, and clock frequency presets.
- Ships a deterministic lab that simulates the same board rules across standard, compact, and wide grids.
- Compares five bot policies over seeded episodes and visualizes both score-per-tick behavior and a spatial capture/EMP field.
- Exports JSON, CSV, and Markdown telemetry briefs with one cached SHA-256 digest, shareable `#sv=` state, verification, and tamper demonstration.

## How we built it

The desktop game is Python with `pygame-ce`; the browser build uses dependency-free canvas JavaScript. `volt-lab.js` reimplements the game rules as a deterministic simulator with seeded randomness, toroidal grid math, policy agents, matrix comparison, bookmark encoding, CSV escaping, SVG rendering, and a bundled SHA-256 implementation. The Node test suite covers the game logic, markup, security boundaries, digest parity, and hostile input handling.

## Challenges

- Mirroring the Python game rules closely enough in the browser lab that policy results mean something.
- Balancing polarity attraction so it feels powerful without removing route planning.
- Keeping overclock, portals, EMP rings, and toroidal movement deterministic across seeded episodes.
- Making dense arcade and lab controls keyboard-usable, including a way to turn character-key shortcuts off.
- Protecting exports against formula-style spreadsheet payloads and hash/state tampering.

## Accomplishments

- A complete arcade game with a coherent custom mechanic set rather than a visual snake clone.
- A documented 455-test Node suite and 31 deterministic in-page lab self-tests.
- Five meaningful bot strategies that make the design measurable and explainable.
- One digest surfaced consistently in the page fingerprint, JSON, CSV, and Markdown export paths.

## What we learned

Game feel and reproducibility can reinforce each other. Once the rules were isolated in a deterministic simulator, balance questions became measurable: how much polarity hunting helps, when portals beat direct routes, and whether overclocking is worth its charge cost. The lab also made edge cases easier to test than they would have been through play alone.

## What's next

- Add more board components, such as inductors, resistors, and timed logic gates.
- Expand the lab with custom policy scripting and longer tournament runs.
- Add replay playback so a judge can scrub a selected bot episode tick by tick.
- Publish additional platform builds only after their test and release pipeline is verified.

## Assistance disclosure

A machine-learning coding assistant helped draft this submission narrative and metadata polish. The author reviewed the repository, checked the claims against the real interface, and remains responsible for the final submission.

## Local verification

Exact test command verified in `package.json`:

```bash
npm test
```

The script runs `node --test` and requires no dependency installation.
