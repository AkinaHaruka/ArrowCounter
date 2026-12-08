Component({
  properties: {
    totalScore: { type: Number, value: 0 },
    expectedMaxScore: { type: Number, value: 0 },
    avgScore: { type: String, value: '0.00' },
    scoreVariance: { type: String, value: '0.0000' },
    scoreStdDev: { type: String, value: '0.0000' },
    tenPlusXCount: { type: Number, value: 0 },
    xCount: { type: Number, value: 0 },
    missCount: { type: Number, value: 0 },
    convertedGrade: { type: String, value: '' },
    gradeLabel: { type: String, value: '' },
  },
});
