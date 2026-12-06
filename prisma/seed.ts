import {
  PrismaClient,
  UserRole,
  TaskCategory,
  TaskComplexity,
  ScoreConfidence,
  ScoreAxis,
  TransactionState,
  LedgerAccountType,
  LedgerEntryType,
  ProposalStatus,
} from "@prisma/client";
import { hashPassword } from "../src/modules/auth/password";

const prisma = new PrismaClient();

export const DEMO_PASSWORD = "password123";

async function main() {
  console.log("Seeding BidPilot database...");

  // Clean existing records in dependency order for idempotent re-seeding
  await prisma.reputationEvidence.deleteMany();
  await prisma.reputationScore.deleteMany();
  await prisma.dispute.deleteMany();
  await prisma.agentActivityLog.deleteMany();
  await prisma.ledgerEntry.deleteMany();
  await prisma.ledgerAccount.deleteMany();
  await prisma.evaluationItem.deleteMany();
  await prisma.evaluation.deleteMany();
  await prisma.delivery.deleteMany();
  await prisma.agreement.deleteMany();
  await prisma.negotiationMessage.deleteMany();
  await prisma.negotiation.deleteMany();
  await prisma.transactionEvent.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.proposal.deleteMany();
  await prisma.privateEvalConfig.deleteMany();
  await prisma.acceptanceCheck.deleteMany();
  await prisma.task.deleteMany();
  await prisma.freelancerProfile.deleteMany();
  await prisma.user.deleteMany();

  const pwHash = hashPassword(DEMO_PASSWORD);

  // 1. System simulated ledger accounts
  const platformSource = await prisma.ledgerAccount.create({
    data: {
      accountType: LedgerAccountType.PLATFORM_SIMULATED_SOURCE,
      label: "Simulated Platform Treasury (Source)",
      balanceCents: 0,
      isSimulated: true,
    },
  });

  await prisma.ledgerAccount.create({
    data: {
      accountType: LedgerAccountType.ESCROW_HOLD,
      label: "Simulated Escrow Hold Pool",
      balanceCents: 0,
      isSimulated: true,
    },
  });

  const agentCommissionAcct = await prisma.ledgerAccount.create({
    data: {
      accountType: LedgerAccountType.AGENT_COMMISSION,
      label: "BidPilot Agent Commission (Simulated)",
      balanceCents: 0,
      isSimulated: true,
    },
  });

  // 2. Client & Admin accounts
  const client1 = await prisma.user.create({
    data: {
      email: "client@bidpilot.demo",
      name: "Elena Vance (Apex Procurement)",
      passwordHash: pwHash,
      role: UserRole.CLIENT,
    },
  });

  const client2 = await prisma.user.create({
    data: {
      email: "client2@bidpilot.demo",
      name: "Marcus Chen (Northstar Labs)",
      passwordHash: pwHash,
      role: UserRole.CLIENT,
    },
  });

  await prisma.user.create({
    data: {
      email: "admin@bidpilot.demo",
      name: "BidPilot Arbitrator",
      passwordHash: pwHash,
      role: UserRole.ADMIN,
    },
  });

  const client1Wallet = await prisma.ledgerAccount.create({
    data: {
      ownerId: client1.id,
      accountType: LedgerAccountType.CLIENT_WALLET,
      label: "Elena Vance Simulated Wallet",
      balanceCents: 1_500_000, // $15,000.00
      isSimulated: true,
    },
  });

  await prisma.ledgerEntry.create({
    data: {
      debitAccountId: platformSource.id,
      creditAccountId: client1Wallet.id,
      amountCents: 1_500_000,
      entryType: LedgerEntryType.SIMULATED_TOPUP,
      description: "Initial simulated client wallet funding ($15,000.00)",
      isSimulated: true,
    },
  });

  const client2Wallet = await prisma.ledgerAccount.create({
    data: {
      ownerId: client2.id,
      accountType: LedgerAccountType.CLIENT_WALLET,
      label: "Marcus Chen Simulated Wallet",
      balanceCents: 1_000_000, // $10,000.00
      isSimulated: true,
    },
  });

  await prisma.ledgerEntry.create({
    data: {
      debitAccountId: platformSource.id,
      creditAccountId: client2Wallet.id,
      amountCents: 1_000_000,
      entryType: LedgerEntryType.SIMULATED_TOPUP,
      description: "Initial simulated client wallet funding ($10,000.00)",
      isSimulated: true,
    },
  });

  // 3. Freelancer accounts (7 distinct profiles)
  const freelancerDefs = [
    {
      email: "maya@bidpilot.demo",
      name: "Maya Lin",
      headline: "Principal Systems & Data Architect (Premium Tier)",
      bio: "12+ years building production APIs, deterministic pipelines, and ML data tooling. Premium pricing backed by near-perfect delivery.",
      categories: [TaskCategory.SOFTWARE, TaskCategory.DATA],
      typicalHourlyCents: 18500,
      completedCount: 8,
      scores: [
        {
          category: TaskCategory.SOFTWARE,
          qualityScore: 95,
          reliabilityScore: 96,
          priceCompetitivenessScore: 52,
          confidence: ScoreConfidence.HIGH,
          sampleCount: 5,
        },
        {
          category: TaskCategory.DATA,
          qualityScore: 93,
          reliabilityScore: 95,
          priceCompetitivenessScore: 55,
          confidence: ScoreConfidence.MEDIUM,
          sampleCount: 3,
        },
      ],
    },
    {
      email: "devon@bidpilot.demo",
      name: "Devon Brooks",
      headline: "Budget Web & Copy Contractor",
      bio: "Fast, low-cost turnaround for scripts, landing copy, and quick prototypes.",
      categories: [TaskCategory.SOFTWARE, TaskCategory.WRITING],
      typicalHourlyCents: 4500,
      completedCount: 5,
      scores: [
        {
          category: TaskCategory.SOFTWARE,
          qualityScore: 61,
          reliabilityScore: 44,
          priceCompetitivenessScore: 91,
          confidence: ScoreConfidence.MEDIUM,
          sampleCount: 3,
        },
        {
          category: TaskCategory.WRITING,
          qualityScore: 64,
          reliabilityScore: 48,
          priceCompetitivenessScore: 89,
          confidence: ScoreConfidence.LOW,
          sampleCount: 2,
        },
      ],
    },
    {
      email: "aria@bidpilot.demo",
      name: "Aria Patel",
      headline: "Product Designer & Technical Writer (New to BidPilot)",
      bio: "Recently joined BidPilot. Portfolio in SaaS UI systems, UX specs, and developer documentation.",
      categories: [TaskCategory.DESIGN, TaskCategory.WRITING],
      typicalHourlyCents: 8500,
      completedCount: 0,
      scores: [
        {
          category: TaskCategory.DESIGN,
          qualityScore: 0,
          reliabilityScore: 0,
          priceCompetitivenessScore: 0,
          confidence: ScoreConfidence.UNVERIFIED,
          sampleCount: 0,
        },
        {
          category: TaskCategory.WRITING,
          qualityScore: 0,
          reliabilityScore: 0,
          priceCompetitivenessScore: 0,
          confidence: ScoreConfidence.UNVERIFIED,
          sampleCount: 0,
        },
      ],
    },
    {
      email: "liam@bidpilot.demo",
      name: "Liam O'Connor",
      headline: "Senior Technical Writer & Research Analyst",
      bio: "Specializes in enterprise whitepapers, RFCs, API documentation, and procurement briefs.",
      categories: [TaskCategory.WRITING],
      typicalHourlyCents: 11000,
      completedCount: 6,
      scores: [
        {
          category: TaskCategory.WRITING,
          qualityScore: 88,
          reliabilityScore: 90,
          priceCompetitivenessScore: 74,
          confidence: ScoreConfidence.HIGH,
          sampleCount: 6,
        },
      ],
    },
    {
      email: "sofia@bidpilot.demo",
      name: "Sofia Alvarez",
      headline: "Data Engineer & Analytics Specialist",
      bio: "Clean CSV/JSON ETL pipelines, schema validation, and reproducible reporting.",
      categories: [TaskCategory.DATA, TaskCategory.SOFTWARE],
      typicalHourlyCents: 9500,
      completedCount: 4,
      scores: [
        {
          category: TaskCategory.DATA,
          qualityScore: 86,
          reliabilityScore: 89,
          priceCompetitivenessScore: 82,
          confidence: ScoreConfidence.MEDIUM,
          sampleCount: 4,
        },
      ],
    },
    {
      email: "kenji@bidpilot.demo",
      name: "Kenji Takahashi",
      headline: "Brand & Design Systems Lead",
      bio: "Figma component libraries, interactive prototypes, and executive decks.",
      categories: [TaskCategory.DESIGN],
      typicalHourlyCents: 13000,
      completedCount: 4,
      scores: [
        {
          category: TaskCategory.DESIGN,
          qualityScore: 91,
          reliabilityScore: 93,
          priceCompetitivenessScore: 64,
          confidence: ScoreConfidence.MEDIUM,
          sampleCount: 4,
        },
      ],
    },
    {
      email: "nina@bidpilot.demo",
      name: "Nina Kowalski",
      headline: "Full-Stack TypeScript Engineer",
      bio: "Next.js, Node, PostgreSQL, and automated test suites with pragmatic pricing.",
      categories: [TaskCategory.SOFTWARE],
      typicalHourlyCents: 10500,
      completedCount: 4,
      scores: [
        {
          category: TaskCategory.SOFTWARE,
          qualityScore: 84,
          reliabilityScore: 85,
          priceCompetitivenessScore: 80,
          confidence: ScoreConfidence.MEDIUM,
          sampleCount: 4,
        },
      ],
    },
  ];

  const freelancerMap = new Map<
    string,
    { userId: string; profileId: string; walletId: string }
  >();

  for (const def of freelancerDefs) {
    const user = await prisma.user.create({
      data: {
        email: def.email,
        name: def.name,
        passwordHash: pwHash,
        role: UserRole.FREELANCER,
      },
    });

    const profile = await prisma.freelancerProfile.create({
      data: {
        userId: user.id,
        headline: def.headline,
        bio: def.bio,
        categories: def.categories,
        typicalHourlyCents: def.typicalHourlyCents,
        completedCount: def.completedCount,
      },
    });

    await prisma.reputationScore.createMany({
      data: def.scores.map((s) => ({
        freelancerProfileId: profile.id,
        category: s.category,
        qualityScore: s.qualityScore,
        reliabilityScore: s.reliabilityScore,
        priceCompetitivenessScore: s.priceCompetitivenessScore,
        confidence: s.confidence,
        sampleCount: s.sampleCount,
      })),
    });

    const wallet = await prisma.ledgerAccount.create({
      data: {
        ownerId: user.id,
        accountType: LedgerAccountType.FREELANCER_WALLET,
        label: `${def.name} Simulated Earnings`,
        balanceCents: 0,
        isSimulated: true,
      },
    });

    freelancerMap.set(def.email, { userId: user.id, profileId: profile.id, walletId: wallet.id });
  }

  // 4. Historical completed transactions (for reputation evidence & comparable price benchmarks)
  const historicalSeeds = [
    {
      freelancerEmail: "maya@bidpilot.demo",
      title: "JSON Schema Validator & API Contract Suite",
      category: TaskCategory.SOFTWARE,
      complexity: TaskComplexity.HIGH,
      maxBudgetCents: 180000, // $1,800
      agreedAmountCents: 155000, // $1,550
      daysAgo: 28,
      evidence: [
        {
          axis: ScoreAxis.QUALITY,
          prev: 92,
          next: 95,
          reason: "Passed all 6 deterministic checks on first submission with zero defects.",
        },
        {
          axis: ScoreAxis.RELIABILITY,
          prev: 94,
          next: 96,
          reason: "Delivered 18 hours ahead of contractual deadline.",
        },
        {
          axis: ScoreAxis.PRICE_COMPETITIVENESS,
          prev: 54,
          next: 52,
          reason: "Agreed at 86% of max budget (premium tier pricing).",
        },
      ],
    },
    {
      freelancerEmail: "nina@bidpilot.demo",
      title: "Webhook Ingestion Microservice in TypeScript",
      category: TaskCategory.SOFTWARE,
      complexity: TaskComplexity.MEDIUM,
      maxBudgetCents: 120000, // $1,200
      agreedAmountCents: 88000, // $880
      daysAgo: 21,
      evidence: [
        {
          axis: ScoreAxis.QUALITY,
          prev: 81,
          next: 84,
          reason: "All deterministic checks passed after 1 minor revision.",
        },
        {
          axis: ScoreAxis.RELIABILITY,
          prev: 83,
          next: 85,
          reason: "Delivered within deadline and responsive during review.",
        },
        {
          axis: ScoreAxis.PRICE_COMPETITIVENESS,
          prev: 77,
          next: 80,
          reason: "Negotiated 26.7% savings below max budget.",
        },
      ],
    },
    {
      freelancerEmail: "devon@bidpilot.demo",
      title: "CLI CSV Normalizer Script",
      category: TaskCategory.SOFTWARE,
      complexity: TaskComplexity.MEDIUM,
      maxBudgetCents: 90000, // $900
      agreedAmountCents: 48000, // $480
      daysAgo: 17,
      evidence: [
        {
          axis: ScoreAxis.QUALITY,
          prev: 66,
          next: 61,
          reason: "Required 2 revision rounds due to missing JSON schema fields.",
        },
        {
          axis: ScoreAxis.RELIABILITY,
          prev: 52,
          next: 44,
          reason: "Submitted after initial target window; missed 1 check initially.",
        },
        {
          axis: ScoreAxis.PRICE_COMPETITIVENESS,
          prev: 88,
          next: 91,
          reason: "Very low quote (53% of budget).",
        },
      ],
    },
    {
      freelancerEmail: "liam@bidpilot.demo",
      title: "Zero-Trust Procurement Security Whitepaper",
      category: TaskCategory.WRITING,
      complexity: TaskComplexity.MEDIUM,
      maxBudgetCents: 100000, // $1,000
      agreedAmountCents: 74000, // $740
      daysAgo: 14,
      evidence: [
        {
          axis: ScoreAxis.QUALITY,
          prev: 85,
          next: 88,
          reason: "All required sections, word counts, and citations verified.",
        },
        {
          axis: ScoreAxis.RELIABILITY,
          prev: 88,
          next: 90,
          reason: "On-time first-pass approval.",
        },
        {
          axis: ScoreAxis.PRICE_COMPETITIVENESS,
          prev: 72,
          next: 74,
          reason: "26% savings achieved vs client budget.",
        },
      ],
    },
    {
      freelancerEmail: "sofia@bidpilot.demo",
      title: "Vendor Spend Dataset Cleaning & CSV Audit",
      category: TaskCategory.DATA,
      complexity: TaskComplexity.MEDIUM,
      maxBudgetCents: 110000, // $1,100
      agreedAmountCents: 76000, // $760
      daysAgo: 10,
      evidence: [
        {
          axis: ScoreAxis.QUALITY,
          prev: 83,
          next: 86,
          reason: "CSV column schema and row range checks passed 100%.",
        },
        {
          axis: ScoreAxis.RELIABILITY,
          prev: 86,
          next: 89,
          reason: "Delivered early with clear notes.",
        },
        {
          axis: ScoreAxis.PRICE_COMPETITIVENESS,
          prev: 79,
          next: 82,
          reason: "30.9% below max budget.",
        },
      ],
    },
    {
      freelancerEmail: "kenji@bidpilot.demo",
      title: "Design Token Spec & Dashboard Component Kit",
      category: TaskCategory.DESIGN,
      complexity: TaskComplexity.HIGH,
      maxBudgetCents: 160000, // $1,600
      agreedAmountCents: 128000, // $1,280
      daysAgo: 7,
      evidence: [
        {
          axis: ScoreAxis.QUALITY,
          prev: 89,
          next: 91,
          reason: "Passed all design specification JSON and asset checks.",
        },
        {
          axis: ScoreAxis.RELIABILITY,
          prev: 91,
          next: 93,
          reason: "Delivered on schedule with zero revision delays.",
        },
        {
          axis: ScoreAxis.PRICE_COMPETITIVENESS,
          prev: 62,
          next: 64,
          reason: "20% savings against max budget.",
        },
      ],
    },
  ];

  for (const h of historicalSeeds) {
    const f = freelancerMap.get(h.freelancerEmail)!;
    const createdDate = new Date(Date.now() - h.daysAgo * 86_400_000);
    const settledDate = new Date(createdDate.getTime() + 3 * 86_400_000);
    const savingsCents = h.maxBudgetCents - h.agreedAmountCents;
    const commissionCents = Math.floor((savingsCents * 1000) / 10000);
    const refundCents = savingsCents - commissionCents;

    const task = await prisma.task.create({
      data: {
        clientId: client2.id,
        title: h.title,
        description: `Historical benchmark task: ${h.title}`,
        category: h.category,
        complexity: h.complexity,
        deliverablesJson: ["Primary deliverable report/artifact"],
        maxBudgetCents: h.maxBudgetCents,
        commissionBps: 1000,
        commissionAcknowledged: true,
        commissionAckAt: createdDate,
        deadline: settledDate,
        revisionLimit: 2,
        reviewWindowMinutes: 60,
        isHistorical: true,
        createdAt: createdDate,
      },
    });

    const proposal = await prisma.proposal.create({
      data: {
        taskId: task.id,
        freelancerId: f.userId,
        proposedPriceCents: h.agreedAmountCents + 10000,
        estimatedDays: 3,
        pitch: "Historical completed engagement.",
        status: ProposalStatus.ACCEPTED,
      },
    });

    const txn = await prisma.transaction.create({
      data: {
        taskId: task.id,
        clientId: client2.id,
        freelancerId: f.userId,
        activeProposalId: proposal.id,
        state: TransactionState.SETTLED,
        maxBudgetCents: h.maxBudgetCents,
        agreedAmountCents: h.agreedAmountCents,
        commissionBps: 1000,
        savingsCents,
        agentCommissionCents: commissionCents,
        clientRefundCents: refundCents,
        settledAt: settledDate,
        isHistorical: true,
        createdAt: createdDate,
      },
    });

    // Credit simulated historical earnings so freelancer wallets reflect history
    await prisma.ledgerAccount.update({
      where: { id: f.walletId },
      data: { balanceCents: { increment: h.agreedAmountCents } },
    });
    await prisma.ledgerAccount.update({
      where: { id: agentCommissionAcct.id },
      data: { balanceCents: { increment: commissionCents } },
    });

    for (const ev of h.evidence) {
      await prisma.reputationEvidence.create({
        data: {
          freelancerProfileId: f.profileId,
          category: h.category,
          transactionId: txn.id,
          scoreAxis: ev.axis,
          previousScore: ev.prev,
          newScore: ev.next,
          delta: ev.next - ev.prev,
          reason: ev.reason,
          createdAt: settledDate,
        },
      });
    }
  }

  // 5. Two live sample tasks (funded & published, ready for live demo)
  const escrowPool = await prisma.ledgerAccount.findFirstOrThrow({
    where: { accountType: LedgerAccountType.ESCROW_HOLD },
  });

  // Sample Task 1: SOFTWARE - API Rate Limiter & Audit JSON Spec
  const task1Budget = 120000; // $1,200.00
  const task1Deadline = new Date(Date.now() + 5 * 86_400_000);
  const task1 = await prisma.task.create({
    data: {
      clientId: client1.id,
      title: "Build Webhook Signature Verifier & Audit Report",
      description:
        "Implement a clean TypeScript/Node webhook signature verification module and submit a structured JSON verification report plus implementation notes.",
      category: TaskCategory.SOFTWARE,
      complexity: TaskComplexity.MEDIUM,
      deliverablesJson: [
        "Markdown technical summary (>= 150 words) with Architecture and Security sections",
        "Structured JSON verification report matching required fields",
      ],
      maxBudgetCents: task1Budget,
      commissionBps: 1000,
      commissionAcknowledged: true,
      commissionAckAt: new Date(),
      deadline: task1Deadline,
      revisionLimit: 2,
      reviewWindowMinutes: 5, // Short 5-minute window for live demo convenience
      acceptanceChecks: {
        create: [
          {
            orderIndex: 0,
            checkType: "WORD_COUNT",
            label: "Minimum technical documentation length",
            description: "Delivered text must contain at least 120 words.",
            configJson: { minWords: 120, maxWords: 3000 },
            required: true,
          },
          {
            orderIndex: 1,
            checkType: "REQUIRED_HEADINGS",
            label: "Required documentation headings",
            description: "Must include Architecture and Security Verification sections.",
            configJson: { headings: ["Architecture", "Security Verification"] },
            required: true,
          },
          {
            orderIndex: 2,
            checkType: "REGEX_NOT_MATCH",
            label: "No placeholder TODOs",
            description: "Submission must not contain unfinished TODO or FIXME markers.",
            configJson: { pattern: "\\b(TODO|FIXME|TBD)\\b", flags: "i" },
            required: true,
          },
          {
            orderIndex: 3,
            checkType: "BEFORE_DEADLINE",
            label: "Submitted before contractual deadline",
            description: "Delivery timestamp must be on or before the agreed deadline.",
            configJson: {},
            required: true,
          },
        ],
      },
      privateEvalConfig: {
        create: {
          internalNotes:
            "Prefer high reliability (>=80) because security code errors are costly. Willing to pay up to ~85% of budget for proven track record, but target 65-75% for mid-tier.",
          weightsJson: { quality: 0.5, reliability: 0.35, price: 0.15 },
          priorityBias: "QUALITY_FIRST",
        },
      },
    },
  });

  const txn1 = await prisma.transaction.create({
    data: {
      taskId: task1.id,
      clientId: client1.id,
      state: TransactionState.PUBLISHED,
      maxBudgetCents: task1Budget,
      commissionBps: 1000,
    },
  });

  // Fund escrow for Task 1 from client1's simulated wallet
  await prisma.ledgerAccount.update({
    where: { id: client1Wallet.id },
    data: { balanceCents: { decrement: task1Budget } },
  });
  await prisma.ledgerAccount.update({
    where: { id: escrowPool.id },
    data: { balanceCents: { increment: task1Budget } },
  });
  await prisma.ledgerEntry.create({
    data: {
      transactionId: txn1.id,
      debitAccountId: client1Wallet.id,
      creditAccountId: escrowPool.id,
      amountCents: task1Budget,
      entryType: LedgerEntryType.FUND_ESCROW,
      description: `Simulated escrow funding for "${task1.title}"`,
      isSimulated: true,
    },
  });
  await prisma.transactionEvent.createMany({
    data: [
      {
        transactionId: txn1.id,
        fromState: null,
        toState: TransactionState.CREATED,
        actorId: client1.id,
        actorRole: "CLIENT",
        reason: "Task created by client",
      },
      {
        transactionId: txn1.id,
        fromState: TransactionState.CREATED,
        toState: TransactionState.FUNDED,
        actorId: client1.id,
        actorRole: "CLIENT",
        reason: "Simulated escrow funded ($1,200.00)",
      },
      {
        transactionId: txn1.id,
        fromState: TransactionState.FUNDED,
        toState: TransactionState.PUBLISHED,
        actorId: client1.id,
        actorRole: "CLIENT",
        reason: "Task published to marketplace",
      },
    ],
  });

  // Sample Task 2: WRITING - Autonomous Procurement Executive Brief
  const task2Budget = 80000; // $800.00
  const task2Deadline = new Date(Date.now() + 4 * 86_400_000);
  const task2 = await prisma.task.create({
    data: {
      clientId: client1.id,
      title: "Executive Brief: Deterministic AI Evaluation in Procurement",
      description:
        "Write an executive-ready brief explaining how deterministic acceptance checks complement autonomous AI negotiation in enterprise vendor hiring.",
      category: TaskCategory.WRITING,
      complexity: TaskComplexity.LOW,
      deliverablesJson: [
        "Executive brief (250-1200 words)",
        "Must cover Executive Summary, Deterministic Checks, and Risk Mitigation",
      ],
      maxBudgetCents: task2Budget,
      commissionBps: 1000,
      commissionAcknowledged: true,
      commissionAckAt: new Date(),
      deadline: task2Deadline,
      revisionLimit: 2,
      reviewWindowMinutes: 5,
      acceptanceChecks: {
        create: [
          {
            orderIndex: 0,
            checkType: "WORD_COUNT",
            label: "Executive brief word count range",
            description: "Text must be between 200 and 1200 words.",
            configJson: { minWords: 200, maxWords: 1200 },
            required: true,
          },
          {
            orderIndex: 1,
            checkType: "REQUIRED_KEYWORDS",
            label: "Required domain concepts",
            description: "Must mention escrow, deterministic, and SHA-256.",
            configJson: { keywords: ["escrow", "deterministic", "SHA-256"], caseSensitive: false },
            required: true,
          },
          {
            orderIndex: 2,
            checkType: "BEFORE_DEADLINE",
            label: "On-time delivery",
            description: "Delivered before deadline.",
            configJson: {},
            required: true,
          },
        ],
      },
      privateEvalConfig: {
        create: {
          internalNotes: "Strong value opportunity. Target $480-$600 if quality score >= 80.",
          weightsJson: { quality: 0.4, reliability: 0.3, price: 0.3 },
          priorityBias: "BALANCED",
        },
      },
    },
  });

  const txn2 = await prisma.transaction.create({
    data: {
      taskId: task2.id,
      clientId: client1.id,
      state: TransactionState.PUBLISHED,
      maxBudgetCents: task2Budget,
      commissionBps: 1000,
    },
  });

  await prisma.ledgerAccount.update({
    where: { id: client1Wallet.id },
    data: { balanceCents: { decrement: task2Budget } },
  });
  await prisma.ledgerAccount.update({
    where: { id: escrowPool.id },
    data: { balanceCents: { increment: task2Budget } },
  });
  await prisma.ledgerEntry.create({
    data: {
      transactionId: txn2.id,
      debitAccountId: client1Wallet.id,
      creditAccountId: escrowPool.id,
      amountCents: task2Budget,
      entryType: LedgerEntryType.FUND_ESCROW,
      description: `Simulated escrow funding for "${task2.title}"`,
      isSimulated: true,
    },
  });
  await prisma.transactionEvent.createMany({
    data: [
      {
        transactionId: txn2.id,
        fromState: null,
        toState: TransactionState.CREATED,
        actorId: client1.id,
        actorRole: "CLIENT",
        reason: "Task created by client",
      },
      {
        transactionId: txn2.id,
        fromState: TransactionState.CREATED,
        toState: TransactionState.FUNDED,
        actorId: client1.id,
        actorRole: "CLIENT",
        reason: "Simulated escrow funded ($800.00)",
      },
      {
        transactionId: txn2.id,
        fromState: TransactionState.FUNDED,
        toState: TransactionState.PUBLISHED,
        actorId: client1.id,
        actorRole: "CLIENT",
        reason: "Task published to marketplace",
      },
    ],
  });

  console.log("Seed completed successfully!");
  console.log(`Demo password for all accounts: ${DEMO_PASSWORD}`);
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
