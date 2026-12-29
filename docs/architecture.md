# Architecture

[README](../README.md) / Architecture

## The main idea

The same two bodies feed both simulators. The physics never depends on the interface.

```mermaid
flowchart LR
  body[body<br>man and woman, materials] --> ct[ct<br>measure and reconstruct]
  body --> therapy[therapy<br>dose engines]
  body --> view3d[3D view]
  ct --> patient
  therapy --> patient[patient<br>four steps]
  ct --> workers[background workers]
  therapy --> workers
  workers --> pages[pages]
  patient --> pages
  shared[shared<br>charts, slices, controls] --> pages
```

Because `model/` folders contain no browser code, tests and accuracy studies run exactly the code that the app runs.

## Staying responsive

Heavy work runs in **web workers**, which are background threads.

| Worker | Job | Behavior |
|---|---|---|
| `ct/worker/worker.ts` | Scan and reconstruct | Sends partial images. A new scan cancels the old one |
| `therapy/worker/dose.ts` | Fast dose, organ statistics | Keeps the dose of each beam, so moving one recalculates only that one |
| `therapy/worker/montecarlo.ts` | Follow particles | Up to six copies, each returning small batches |

Monte Carlo batches are independent. Their spread gives the noise figure on screen.

## Loading the body

Each body is stored as small compressed files in `src/body/data/`. Only the chosen one is downloaded. The tissue grid (2 MB) is kept packed in memory, and only the slices that are needed are unpacked. The 3D surfaces are split by layer, and a layer is downloaded the first time it is shown.

## One set of coordinates

Everything is in centimeters. `x` points to the patient's left, `y` to the back and `z` to the head, with `z = 0` at the soles of the feet. Slices are drawn as doctors view them, from the feet, so the patient's left is on your right.

## Rules the code follows

- Results are never adjusted to look better.
- A value that cannot be calculated is shown as a dash, never as a guess.
- Numbers on the accuracy page are read from `results/`, not typed by hand.
- Random numbers start from a fixed seed, so a test gives the same answer every time.
- The code has no comments. Names and these pages carry the explanation.

## Tools

TypeScript, React and Vite. Charts use uPlot, equations use KaTeX and the 3D view uses three.js. Slices are drawn with Canvas. Tests use Vitest and Playwright. Python, with SciPy and scikit-image, builds the data tables and the independent reference.
