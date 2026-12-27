# GlideSlope — 3D Approach & Landing Simulator

A realistic 3D web & mobile flight landing game built with **Three.js**, **TypeScript**, and **Vite**.

## Features
- **Flight Physics & Handling**: Smooth Pitch, Roll, Yaw, and Throttle (0%–100%) with lift/drag mechanics, engine spool lag, ground effect, crosswind/gusts/windshear, AoA stall warning, and toggleable **Arcade Assist** / **Realistic Sim** handling.
- **Retractable Landing Gear System**: Animated nose gear & dual 4-wheel main bogies with bay doors, oleo strut compression, wheel spin, drag penalty when extended, and ground friction/colliders active only when locked down (gear-up belly-landing crash + low-altitude warning).
- **Flight Assist Systems**:
  - **Flaps**: `UP (0°)` / `T/O (15°)` / `LDG (35°)` animated slotted trailing-edge flaps.
  - **Airbrakes / Spoilers**: Hinged top-wing panels adding drag mid-air and lift-dump on touchdown.
  - **Wheel Brakes**: High-grip runway braking with tire smoke puffs.
- **Camera Controller**: Toggle (`C`) between a spring-damped **3rd-Person Chase Camera** (drag to orbit) and a **1st-Person 3D Virtual Cockpit** with live canvas **PFD** (ILS diamonds), **ND**, **EICAS**, animated 3D yoke, throttle quadrant, flap lever, and gear lever/LEDs.
- **5 Scenic Maps (incl. Full 6-Min Route)**:
  - **Nagpur → Mumbai (`NAG → BOM`)**: Take off from `NAG 14`, climb past Wardha (`WRD`), Aurangabad (`AUR`), and the **Western Ghats (`GHT`)** through clouds & golden-sunset sky transition, then land at Mumbai (`BOM 27`) with **live route bar, ETA, fuel burn, Autopilot (`AP` / `X`), and time speed (`1× / 2× / 4×` / `T`)**!
  - Plus 4 classic approaches: `PYG 20` Pakyong Sunset, `BOM 27` Mumbai Night Crosswind, `ATQ 34` Amritsar Morning Fog, and `ISB 28R` Islamabad Dawn.
- **Full Mobile & Desktop Support**: Responsive portrait & landscape phone/tablet layouts, safe-area insets (`100dvh`), PWA manifest, multi-touch pointer isolation, joystick ground nosewheel steering after landing, PC keyboard/mouse, and Gamepad API support.
- **Synthesized Web Audio**: Engine spool whine, wind/airbrake rush, gear/flap mechanics, touchdown thump, tire chirp, and warning chimes.

## Controls

| Action | PC Keyboard / Mouse | Touch / Mobile | Gamepad |
| :--- | :--- | :--- | :--- |
| Pitch | `W` / `S` or `↑` / `↓` | Virtual Joystick | Left Stick Y |
| Roll / Bank | `A` / `D` or `←` / `→` | Virtual Joystick | Left Stick X |
| Rudder Yaw / Steering | `Q` / `E` | Auto-assisted | D-Pad L/R |
| Throttle (`0%–100%`) | `Shift`/`Ctrl`, `=`/`-`, Wheel | Vertical `THR` Slider | `RT` / `LT` |
| Landing Gear (`Up/Down`) | `G` | `Landing Gear` button | `B` / `Circle` |
| Flaps (`0°/15°/35°`) | `F` / `V` (`Shift+F`) | `UP` / `T/O` / `LDG` | `RB` / `LB` |
| Airbrakes / Spoilers | `B` | `AIRBRAKE` button | `X` / `Square` |
| Wheel Brakes | Hold `Space` | Hold `Brake` button | `A` / `Cross` |
| Camera Toggle | `C` | `Chase` / `Cockpit` | `Y` / `Triangle` |
| Restart / Pause | `R` / `P` or `Esc` | Top bar buttons | `Start` |

## Local Development

```bash
npm install
npm run dev
```

To test on a mobile device over the same Wi-Fi:

```bash
npm run dev -- --host
```

## Production Build

```bash
npm run build
```

Includes a GitHub Pages workflow (`.github/workflows/deploy.yml`) for automatic deployment on push to `main`.
