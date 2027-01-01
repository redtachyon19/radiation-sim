# CT scanner

[README](../README.md) / CT scanner

![A CT scan of the chest](images/ct.png)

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

## Things to try

Each setting explains itself when you point at the *i* beside it, and says what is normal once you change it.

- Lower *Radiation dose* to 10 mAs. Grain appears, and at the shoulders streaks run side to side, where rays cross both of them. This is the trade every scan makes: a clearer picture costs the patient more radiation.
- Set *Angles* to 60. Streaks spread from every sharp edge. Then choose *Iterative*: the same data with most streaks gone, and some fine detail too.
- Set *Filter* to *None*. The image turns into a blur, which shows what the filter does.
- Move the line to the head and turn off *Beam hardening correction*. The middle of the brain looks darker than it is.
- Turn on *Titanium skeleton*, under *Patient*. Far fewer X-rays get through metal than bone, so dark bands and streaks spread from it.
- Move the line to the head and choose the *Brain* contrast. Fluid and brain differ by so little that it has to be stretched.
- Choose *Error* to see where a scan is wrong, not just that it is.

## Results

The numbers at the top are compared with a normal scan at the same height, made in the background with real bones and the arms out of the way. The graphs below them:

| Graph | What it shows |
|---|---|
| Line | CT numbers along the dashed line, in the scan and in the true body |
| Brightness | How much of the image has each CT number, with the chosen contrast shaded |
| Tissues | The average of each tissue, scanned and true |
| Energies | The beam before and after the body. Weak X-rays are absorbed first |
| Detector | Photons counted at the latest angle, which moves as the scanner turns |

The scale beside the image shows what each gray means. The names are the tissues in this slice, with their true CT numbers. The green box is the chosen contrast: only numbers inside it get different grays. Point at the image, and an arrow shows where that spot lies.

*Contrast* only changes how a finished scan is shown. *Lung* and *Brain* are offered only where the slice has them.

## What it leaves out

- The arms are raised out of the way unless *Arms in the scan* is on. The scan is then 70 cm wide instead of 50, with the same number of pixels.
- It scans one flat slice at a time, not a spiral through the body.
- X-rays that scatter in the body and still reach the detector are ignored.
- The number of photons per mAs is a realistic choice, not a measurement of one scanner. It is the same at every voltage, while a real tube gives fewer at low voltage. So *Dose to this slice* is right when you change the radiation dose, but too high for low voltage.

How well it works: [Accuracy](accuracy.md#ct-scanner)
