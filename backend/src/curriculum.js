export const addDays = (date, days) =>
  new Date(Date.parse(date + "T00:00:00Z") + days * 86400000)
    .toISOString()
    .slice(0, 10);
export const weekday = (date) => new Date(date + "T00:00:00Z").getUTCDay();
export const monday = (date) => addDays(date, -(weekday(date) + 6) % 7);
export const weeklySchedule = [
  [
    [null, 60, "Mini tryout"],
    [null, 30, "Evaluasi"],
  ],
  [
    ["PK", 75],
    ["PBM", 30],
  ],
  [
    ["PM", 75],
    ["LBI", 30],
  ],
  [
    ["PBM", 60],
    ["PU", 45],
  ],
  [
    ["PK", 75],
    ["LBE", 30],
  ],
  [
    ["PM", 75],
    ["PPU", 30],
  ],
  [
    ["PK", 40],
    ["PM", 35],
    ["LBI", 45],
  ],
];
const themes = [
  ["2026-12-07", "Fondasi aritmetika dan bacaan"],
  ["2026-12-14", "Pecahan, desimal, dan bacaan efektif"],
  ["2026-12-21", "Aljabar dan penalaran"],
  ["2026-12-28", "Relasi, fungsi, dan interpretasi"],
  ["2027-01-04", "Geometri bidang"],
  ["2027-01-11", "Geometri ruang"],
  ["2027-01-18", "Statistika"],
  ["2027-01-25", "Peluang"],
  ["2027-02-01", "Eksponen dan bentuk akar"],
  ["2027-02-08", "Fungsi dan grafik"],
  ["2027-02-15", "Optimasi dan pemodelan matematika"],
  ["2027-02-22", "Soal konsep campuran"],
  ...["2027-03-01", "2027-03-08", "2027-03-15", "2027-03-22", "2027-03-29"].map(
    (d) => [d, "Latihan intensif dan remediasi terarah"],
  ),
  ...["2027-04-05", "2027-04-12", "2027-04-19", "2027-04-26"].map((d) => [
    d,
    "Simulasi ujian dan evaluasi akhir",
  ]),
];
const detailed = {
  "2026-12-09": ["Kalimat inti dan SPOK", "Logika dasar"],
  "2026-12-10": ["Operasi bilangan dan pecahan", "Gagasan utama (main idea)"],
  "2026-12-11": ["Rasio kontekstual", "Makna kata"],
  "2026-12-12": ["Persentase", "Perbandingan", "Gagasan utama"],
  "2026-12-14": ["Pecahan dan desimal", "Kalimat efektif"],
  "2026-12-15": ["Diskon, untung, dan rugi", "Informasi eksplisit"],
  "2026-12-16": ["Konjungsi", "Penalaran deduktif"],
  "2026-12-17": ["Rasio dan proporsi", "Kosakata dalam konteks"],
  "2026-12-18": ["Skala dan laju", "Hubungan semantik"],
  "2026-12-19": ["Aritmetika campuran", "Aritmetika kontekstual", "Inferensi"],
  "2026-12-21": ["Bentuk aljabar", "Kata mubazir"],
  "2026-12-22": ["Pemodelan linear", "Simpulan"],
  "2026-12-23": ["Kohesi", "Penalaran induktif"],
  "2026-12-24": ["Persamaan dan pertidaksamaan", "Inferensi bacaan"],
  "2026-12-25": ["Sistem persamaan linear", "Makna kontekstual"],
  "2026-12-26": [
    "Penguatan aljabar",
    "Evaluasi argumen",
    "Evaluasi argumen bacaan",
  ],
  "2026-12-28": ["Relasi dan fungsi", "Diksi"],
  "2026-12-29": ["Interpretasi grafik", "Tujuan penulis"],
  "2026-12-30": ["Urutan kalimat", "Penalaran kuantitatif"],
  "2026-12-31": ["Barisan dan pola", "Kata rujukan"],
  "2027-01-01": ["Pertumbuhan dan perubahan", "Fungsi kontekstual"],
  "2027-01-02": [
    "Fungsi kontekstual",
    "Pertumbuhan dan perubahan",
    "Literasi ilmiah",
  ],
};
const verbal = {
  PBM: "Kalimat efektif dan kepaduan bacaan",
  PU: "Penalaran dan evaluasi argumen",
  LBI: "Inferensi dan pemahaman bacaan",
  LBE: "Reading comprehension dan kosakata",
  PPU: "Makna kontekstual dan hubungan semantik",
};
export function seedCurriculum(db, userId) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const weekInsert = db.prepare(
      "INSERT OR IGNORE INTO curriculum_weeks VALUES(?,?,?)",
    );
    const taskInsert = db.prepare(
      "INSERT OR IGNORE INTO learning_tasks(user_id,date,subject_id,title,minutes,week_id,planning_basis,seed_key,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
    );
    for (const [start, theme] of themes) {
      weekInsert.run(start, addDays(start, 6), theme);
      for (let i = 0; i < 7; i++) {
        const date = addDays(start, i);
        if (date < "2026-12-09" || date > "2027-04-30") continue;
        weeklySchedule[weekday(date)].forEach(
          ([subject, minutes, title], index) => {
            const dailyTheme =
              date >= "2027-04-01"
                ? "Simulasi ujian dan evaluasi akhir"
                : theme;
            const topic =
              detailed[date]?.[index] ||
              title ||
              (verbal[subject]
                ? verbal[subject]
                : `Pendalaman ${dailyTheme.toLowerCase()} (${subject})`);
            taskInsert.run(
              userId,
              date,
              subject,
              topic,
              minutes,
              start,
              detailed[date] || title ? "detailed" : "theme",
              `${date}:${index}`,
              new Date().toISOString(),
            );
          },
        );
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
