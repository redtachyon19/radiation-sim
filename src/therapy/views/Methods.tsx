import { Eq, M, MethodsPage, Table } from '../../shared/prose.tsx';
import results from '../../../results/therapy.json' with { type: 'json' };
import type { Sex } from '../../body/model/anatomy.ts';
import { caseById, type CaseId } from '../model/cases.ts';

export function Methods() {
  return (
    <MethodsPage title="How the treatment simulator works" sections={[['idea', 'The idea'], ['photons', 'Photons, fast'], ['protons', 'Protons, fast'], ['montecarlo', 'Monte Carlo'], ['reading', 'Reading a plan'], ['harm', 'Harm'], ['check', 'Accuracy'], ['limits', 'Limits']]}>
      <h2 id="idea">The idea</h2>
      <p>Radiation damages cells. One beam strong enough to kill a tumor would also harm everything in its path, so treatments cross several beams at the tumor. Dose is measured in gray (Gy): one joule absorbed per kilogram.</p>
      <h2 id="photons">Photons, fast</h2>
      <p>The first step finds how much energy the beam releases at each point. It falls with depth <M>d</M>, measured as the equal thickness of water, and with distance <M>r</M> from the source.</p>
      <Eq label="Energy released by the beam" tex={String.raw`T=\Big(\frac{r_0}{r}\Big)^{2}\sum_E \Psi(E)\,\frac{\mu(E)}{\rho}\,e^{-\mu(E)\,d}`} />
      <p>That energy does not stay put. Electrons carry some a centimeter or two, and scattered photons carry some much further. The second step moves it along 68 directions, using</p>
      <Eq label="Energy carried in one direction" tex={String.raw`k_\theta(s)=A_\theta e^{-a_\theta s}+B_\theta e^{-b_\theta s}`} />
      <p>The four numbers per direction are fitted to this project's own Monte Carlo. This is the collapsed cone method that hospitals use too.</p>
      <h2 id="protons">Protons, fast</h2>
      <p>A proton loses energy slowly at first and quickly at the end, so it gives most of its dose just before it stops. This is the Bragg peak. The Bethe formula sets how fast it slows:</p>
      <Eq label="Bethe formula for stopping power" tex={String.raw`-\frac{dE}{dx}=0.307\,\rho\,\frac{Z}{A}\,\frac{1}{\beta^{2}}\Big[\tfrac12\ln\frac{2m_ec^2\beta^2\gamma^2T_{\max}}{I^2}-\beta^2\Big]`} />
      <p>One peak is too narrow for a tumor. Several energies are stacked so that their peaks add up to a flat region, and this is repeated for a grid of thin beams that covers the tumor.</p>
      <h2 id="montecarlo">Monte Carlo</h2>
      <p>This engine takes no shortcuts with geometry. It follows millions of particles one at a time and rolls dice for each event: how far a photon travels, whether it scatters, is absorbed or makes an electron pair, and which way everything flies off. The answer is noisy at first and settles as more particles are added. It runs on several processor cores until the noise is under 3%.</p>
      <h2 id="reading">Reading a plan</h2>
      <ul>
        <li><b>Prescription:</b> the dose the target needs on average. <i>Total dose</i> starts there, and every plan is scaled to it.</li>
        <li><b>95% of target gets:</b> close to the prescription means no part of the tumor is missed.</li>
        <li><b>Outside target:</b> dose added up over all healthy tissue. Lower is better.</li>
        <li><b>Dose across each organ:</b> the target's line should stay high and then drop sharply. Every other line should fall early.</li>
      </ul>
      <h2 id="harm">Harm</h2>
      <p>Each organ is held against the limit hospitals plan with. Some limits are for the highest dose, because one damaged spot is enough, as in the spinal cord. Others are for the average or for how much of the organ gets a dose, because the rest can make up for the damage, as in the lungs.</p>
      <p>The limits assume about 2 Gy a day. Over a limit, harm is more likely but not certain. Under it, some risk remains. The breast has no limit that is widely agreed on. All limits and their sources are in the <a href="https://github.com/redtachyon19/radiation-sim/blob/main/docs/therapy.md#what-this-does-to-the-patient">documentation</a>.</p>
      <h2 id="check">Accuracy</h2>
      <p>Points agree when the two engines are within 3% of the prescription or 3 mm. Noise is that of the Monte Carlo result.</p>
      <Table head={['Case', 'Points that agree', 'Engine difference', 'Noise']} rows={results.cases.map((c) => [
        `${caseById(c.sex as Sex, c.case as CaseId).name}, ${c.modality}s`, `${c.passingPercent}%`, `${c.engineDifferencePercent}%`, `${c.noisePercent}%`,
      ])} />
      <p>Protons in lung differ most. Each proton meets a different mix of air and solid tissue and stops at a different depth, which the fast method cannot follow.</p>
      <h2 id="limits">Limits</h2>
      <ul>
        <li>This is a teaching model. It must never be used to plan a treatment.</li>
        <li>All beams lie in one plane and have one strength across their width.</li>
        <li>The photon beam is a typical 6 MV mix of energies, not a copy of one machine. Stray electrons from the machine are left out, so skin dose reads low.</li>
        <li>Protons that hit a nucleus are treated simply: 60% of their energy stays there and the rest leaves.</li>
        <li>It holds doses against limits, which shows where harm becomes more likely. It cannot say whether one person is cured or harmed.</li>
      </ul>
    </MethodsPage>
  );
}
