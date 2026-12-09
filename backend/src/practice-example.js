export const example = {
  schemaVersion: 1,
  externalId: "contoh-studypath-01",
  title: "Contoh paket lintas subtes",
  description: "Contoh orisinal untuk menguji format impor.",
  type: "mixed",
  date: "2026-12-09",
  estimatedMinutes: 6,
  passages: [
    {
      id: "p1",
      title: "Library visits",
      content:
        "A library tracked visits over two days.\n\n| Day | Visits |\n| --- | --- |\n| Monday | 12 |\n| Tuesday | 18 |",
    },
  ],
  questions: [
    {
      externalId: "q1",
      subject: "LBE",
      topic: "Explicit information",
      difficulty: "easy",
      type: "single_choice",
      passageId: "p1",
      prompt: "Which day had **more** visits?",
      options: [
        {
          id: "A",
          text: "Monday",
        },
        {
          id: "B",
          text: "Tuesday",
        },
      ],
      correctAnswer: "B",
      explanation: "Tuesday had 18 visits, compared with 12 on Monday.",
      estimatedSeconds: 45,
    },
    {
      externalId: "q2",
      subject: "PK",
      topic: "Bilangan genap",
      difficulty: "easy",
      type: "multiple_choice",
      prompt: "Pilih semua bilangan genap.",
      options: [
        {
          id: "A",
          text: "$2$",
        },
        {
          id: "B",
          text: "$3$",
        },
        {
          id: "C",
          text: "$4$",
        },
      ],
      correctAnswer: ["A", "C"],
      explanation: "Bilangan genap habis dibagi dua.",
    },
    {
      externalId: "q3",
      subject: "PM",
      topic: "Rasio",
      difficulty: "medium",
      type: "numeric",
      passageId: "p1",
      prompt: "Berapa hasil $\\frac{18}{12}$ dalam bentuk desimal?",
      acceptedAnswers: ["1.5"],
      explanation: "$\\frac{18}{12} = \\frac{3}{2} = 1.5$.",
    },
    {
      externalId: "q4",
      subject: "PBM",
      topic: "Kata baku",
      difficulty: "easy",
      type: "short_answer",
      prompt: "Lengkapi dengan bentuk baku dari *aktifitas*.",
      acceptedAnswers: ["aktivitas"],
      explanation: "Bentuk bakunya adalah **aktivitas**.",
    },
  ],
};
