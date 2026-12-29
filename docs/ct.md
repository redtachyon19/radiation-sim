# CT scanner

[README](../README.md) / CT scanner

![The tumor outlined on a CT scan](images/scan.png)

## The problem

An X-ray picture flattens everything along each ray into one number. CT takes many such pictures from all around the body and asks: *what cross-section could have produced all of them?*

## From body to image

1. **Follow the rays.** For each of 640 detectors at each angle, the app calculates the length of every material along the ray, by stepping through the 1 mm cells it crosses.
2. **Absorb the beam.** The beam is a mix of X-ray energies. Each is weakened by a different amount.
3. **Count photons.** Arrivals are random, so each count is slightly off. Fewer photons means more grain.
4. **Reconstruct.** The image is computed from the counts alone.
5. **Convert to CT numbers.** Water is 0 HU and air is −1000 HU.

The code for each step is in `src/ct/model/`: `trace.ts`, `spectrum.ts`, `scanner.ts`, then `fbp.ts` or `iterative.ts`, and `image.ts`.

## Two ways to reconstruct

| | Direct | Iterative |
|---|---|---|
| Idea | Sharpen each measurement, then smear it back across the image | Guess, simulate the scan, correct the guess, repeat |
| Name | Filtered backprojection | Algebraic reconstruction with total variation smoothing |
| Speed | Fast, and builds up as the scanner turns | Several rounds over all the data |
| Best when | There are plenty of angles | There are few angles |

## Experiments

| Experiment | What to notice |
|---|---|
| Chest | A clean scan. The round spot in the right lung is a tumor |
| Head | Fluid and brain differ by so little that the contrast has to be stretched |
| Too few angles | Streaks spread from every sharp edge |
| Few angles, iterative | The same data with most streaks gone, and some fine detail too |
| Low dose | Streaks run side to side, where rays cross the shoulders |
| Metal hip | Almost nothing gets through the titanium |

Then try your own:

- Set the filter to *None*. The image turns into a blur, which shows what the filter does.
- Turn off beam hardening correction and view the head with the *Brain* contrast.
- Choose *Error* to see where a scan is wrong, not just that it is.

## What it leaves out

- The arms are always out of the way, as if raised above the head.
- It scans one flat slice at a time, not a spiral through the body.
- X-rays that scatter in the body and still reach the detector are ignored.
- The number of photons per mAs is a realistic choice, not a measurement of one scanner.

How well it works: [Accuracy](accuracy.md#ct-scanner)
