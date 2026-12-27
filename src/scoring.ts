import { FlightTelemetry, Scenario, ScoreBreakdown } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function calculateLandingScore(t: FlightTelemetry, sc: Scenario): ScoreBreakdown {
  if (t.crashReason) {
    return {
      total: 0,
      grade: 'CRASH',
      touchdownScore: 0,
      stoppingScore: 0,
      challengeScore: 0,
      centerlineScore: 0,
      zoneScore: 0,
      challengePassed: false,
      touchdownLabel: 'Impact',
      stopDistanceFromBoxM: 0,
      summaryNote: t.crashReason,
    };
  }

  // 1. Touchdown Smoothness (max 280)
  const fpm = t.touchdownFpm;
  let touchdownScore = 0;
  let touchdownLabel = 'Firm';
  if (fpm <= 90) {
    touchdownScore = 280;
    touchdownLabel = 'BUTTER!';
  } else if (fpm <= 150) {
    touchdownScore = Math.round(280 - ((fpm - 90) / 60) * 32);
    touchdownLabel = 'Silk smooth';
  } else if (fpm <= 250) {
    touchdownScore = Math.round(248 - ((fpm - 150) / 100) * 58);
    touchdownLabel = 'Great';
  } else if (fpm <= 400) {
    touchdownScore = Math.round(190 - ((fpm - 250) / 150) * 90);
    touchdownLabel = 'Firm';
  } else {
    touchdownScore = Math.round(clamp(100 - ((fpm - 400) / 250) * 80, 15, 100));
    touchdownLabel = 'Hard!';
  }
  if (t.bounced) {
    touchdownScore = Math.max(20, touchdownScore - 45);
    touchdownLabel += ' (Bounced)';
  }

  // 2. Stopping Accuracy inside target red box (max 240)
  const boxStart = sc.targetBoxStartM;
  const boxEnd = sc.targetBoxStartM + sc.targetBoxLengthM;
  const boxCenter = (boxStart + boxEnd) / 2;
  const nosePos = t.distanceAlongRunwayM;
  let stopDistanceFromBoxM = 0;
  let stoppingScore = 240;

  if (nosePos >= boxStart && nosePos <= boxEnd) {
    // Inside the target box: bonus for centering!
    const distFromCenter = Math.abs(nosePos - boxCenter);
    const halfLen = sc.targetBoxLengthM / 2;
    stoppingScore = Math.round(240 - (distFromCenter / halfLen) * 28);
    stopDistanceFromBoxM = 0;
  } else {
    stopDistanceFromBoxM =
      nosePos < boxStart ? Math.round(boxStart - nosePos) : Math.round(nosePos - boxEnd);
    stoppingScore = Math.round(clamp(200 - stopDistanceFromBoxM * 0.45, 20, 200));
  }

  // 3. Centreline Alignment (max 160)
  const clErr = Math.abs(t.touchdownCenterlineM);
  let centerlineScore = 0;
  if (clErr <= 2) centerlineScore = 160;
  else if (clErr <= 5) centerlineScore = Math.round(160 - ((clErr - 2) / 3) * 22);
  else if (clErr <= 12) centerlineScore = Math.round(138 - ((clErr - 5) / 7) * 68);
  else centerlineScore = Math.round(clamp(70 - (clErr - 12) * 5, 0, 70));

  // 4. Touchdown Zone Accuracy (max 120) — aim point ±120 m is ideal
  const tdErr = Math.abs(t.touchdownDistFromThresholdM - sc.aimPointM);
  let zoneScore = 0;
  if (tdErr <= 80) zoneScore = 120;
  else if (tdErr <= 200) zoneScore = Math.round(120 - ((tdErr - 80) / 120) * 35);
  else if (tdErr <= 450) zoneScore = Math.round(85 - ((tdErr - 200) / 250) * 55);
  else zoneScore = Math.round(clamp(30 - (tdErr - 450) * 0.08, 0, 30));

  // 5. Scenario Challenge Objective (max 200)
  let challengePassed = false;
  if (sc.id === 'nag-bom-route') {
    challengePassed = t.touchdownGearDown && fpm <= sc.maxButterFpm && clErr <= sc.maxCenterlineM;
  } else if (sc.id === 'pyg-20') {
    challengePassed =
      t.touchdownGearDown &&
      fpm <= sc.maxButterFpm &&
      clErr <= sc.maxCenterlineM &&
      stopDistanceFromBoxM === 0;
  } else if (sc.id === 'bom-27' || sc.id === 'atq-34') {
    challengePassed = t.touchdownGearDown && clErr <= sc.maxCenterlineM;
  } else {
    challengePassed = t.touchdownGearDown && fpm <= sc.maxButterFpm;
  }
  const challengeScore = challengePassed ? 200 : Math.round((touchdownScore / 280) * 55);

  const total = clamp(
    touchdownScore + stoppingScore + challengeScore + centerlineScore + zoneScore,
    0,
    1000
  );

  let grade = 'C';
  if (total >= 940) grade = 'S+';
  else if (total >= 860) grade = 'S';
  else if (total >= 750) grade = 'A';
  else if (total >= 620) grade = 'B';
  else if (total >= 480) grade = 'C';
  else grade = 'D';

  const summaryNote = challengePassed
    ? `Challenge complete! ${touchdownLabel} at ${fpm} fpm.`
    : stopDistanceFromBoxM > 0 && sc.id === 'pyg-20'
    ? `Stopped ${stopDistanceFromBoxM} m outside the red box.`
    : clErr > sc.maxCenterlineM
    ? `Touchdown was ${clErr.toFixed(1)} m off centreline (limit ${sc.maxCenterlineM} m).`
    : `Touchdown was ${fpm} fpm (target <${sc.maxButterFpm} fpm).`;

  return {
    total,
    grade,
    touchdownScore,
    stoppingScore,
    challengeScore,
    centerlineScore,
    zoneScore,
    challengePassed,
    touchdownLabel,
    stopDistanceFromBoxM,
    summaryNote,
  };
}
