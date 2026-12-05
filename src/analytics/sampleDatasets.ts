import { DataRow, DatasetRecord } from './types';

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function normal(rng: () => number, meanVal: number, sd: number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return meanVal + z * sd;
}

function buildSaasDataset(): DatasetRecord {
  const rng = createRng(4207);
  const plans = ['Starter', 'Growth', 'Enterprise'] as const;
  const channels = ['Organic Search', 'Product-Led', 'Outbound Sales', 'Partner'] as const;
  const regions = ['North America', 'Europe', 'APAC'] as const;
  const quarters = ['2025-Q1', '2025-Q2', '2025-Q3', '2025-Q4'] as const;

  const rows: DataRow[] = [];

  for (let i = 1; i <= 120; i += 1) {
    const planRoll = rng();
    const plan = planRoll < 0.44 ? plans[0] : planRoll < 0.8 ? plans[1] : plans[2];
    const channel =
      plan === 'Enterprise'
        ? rng() < 0.65
          ? 'Outbound Sales'
          : 'Partner'
        : channels[Math.floor(rng() * channels.length)];
    const region = regions[Math.floor(rng() * regions.length)];
    const signupQuarter = quarters[Math.floor(rng() * quarters.length)];

    const baseMrr = plan === 'Starter' ? 190 : plan === 'Growth' ? 780 : 3250;
    const seats =
      plan === 'Starter'
        ? Math.max(2, Math.round(normal(rng, 6, 2.2)))
        : plan === 'Growth'
          ? Math.max(8, Math.round(normal(rng, 24, 6.5)))
          : Math.max(35, Math.round(normal(rng, 92, 24)));

    let monthlyMrr = Math.max(99, Math.round(baseMrr + seats * (plan === 'Enterprise' ? 28 : 16) + normal(rng, 0, baseMrr * 0.12)));

    // Plant realistic churn drivers: lower onboarding completion & elevated support tickets
    const onboardingPct = Math.max(18, Math.min(100, Math.round(normal(rng, plan === 'Enterprise' ? 84 : 74, 18))));
    const baseTickets = onboardingPct < 55 ? 7.8 : 2.3;
    let supportTickets = Math.max(0, Math.round(normal(rng, baseTickets, 2.1)));
    const weeklyActiveHours = Math.max(
      1.5,
      Math.round((seats * 0.42 + onboardingPct * 0.14 - supportTickets * 0.8 + normal(rng, 4, 3.2)) * 10) / 10
    );

    const churnProb =
      0.06 +
      (onboardingPct < 55 ? 0.36 : 0) +
      (supportTickets >= 6 ? 0.28 : 0) +
      (plan === 'Starter' ? 0.12 : plan === 'Enterprise' ? -0.05 : 0);
    const churned = rng() < Math.max(0.02, Math.min(0.88, churnProb)) ? 'Churned' : 'Retained';

    const npsBase = churned === 'Churned' ? 24 : 68;
    const npsScore =
      i % 29 === 0
        ? null // Plant realistic ~3.3% missing NPS responses for Data Quality audit
        : Math.max(-60, Math.min(100, Math.round(normal(rng, npsBase - supportTickets * 3.1, 14))));

    // Plant 3 realistic anomalies (enterprise billing spike & extreme ticket storm)
    if (i === 17) monthlyMrr = 14800;
    if (i === 63) monthlyMrr = 13250;
    if (i === 94) supportTickets = 23;

    rows.push({
      account_id: `ACC-${String(1000 + i)}`,
      plan_tier: plan,
      channel,
      region,
      signup_quarter: signupQuarter,
      seats,
      monthly_mrr: monthlyMrr,
      onboarding_pct: onboardingPct,
      weekly_active_hrs: weeklyActiveHours,
      support_tickets: supportTickets,
      nps_score: npsScore,
      churn_status: churned,
    });
  }

  return {
    id: 'saas-churn',
    name: 'SaaS Revenue & Churn Cohort',
    fileName: 'saas_subscriptions.csv',
    domain: 'B2B SaaS Analytics',
    description:
      '120 subscription accounts tracking MRR, seat expansion, onboarding completion, support load, NPS, and retention across plan tiers.',
    columns: [
      'account_id',
      'plan_tier',
      'channel',
      'region',
      'signup_quarter',
      'seats',
      'monthly_mrr',
      'onboarding_pct',
      'weekly_active_hrs',
      'support_tickets',
      'nps_score',
      'churn_status',
    ],
    rows,
    starterQueries: [
      {
        id: 'q1',
        title: 'Revenue & seats by plan tier',
        question: 'Summarize total MRR, average MRR, and account count by plan tier.',
        sql: `SELECT plan_tier, COUNT(*) AS accounts, SUM(monthly_mrr) AS total_mrr, ROUND(AVG(monthly_mrr), 1) AS avg_mrr\nFROM dataset\nGROUP BY plan_tier\nORDER BY total_mrr DESC`,
      },
      {
        id: 'q2',
        title: 'Support tickets vs. churn status',
        question: 'Compare average support tickets, onboarding completion, and NPS between churned and retained accounts.',
        sql: `SELECT churn_status, COUNT(*) AS accounts, ROUND(AVG(support_tickets), 2) AS avg_tickets, ROUND(AVG(onboarding_pct), 1) AS avg_onboarding\nFROM dataset\nGROUP BY churn_status`,
      },
      {
        id: 'q3',
        title: 'Acquisition channel performance',
        question: 'Which acquisition channels generate the highest average MRR?',
        sql: `SELECT channel, COUNT(*) AS accounts, ROUND(AVG(monthly_mrr), 0) AS avg_mrr, ROUND(AVG(nps_score), 1) AS avg_nps\nFROM dataset\nGROUP BY channel\nORDER BY avg_mrr DESC`,
      },
      {
        id: 'q4',
        title: 'High-risk enterprise & growth accounts',
        question: 'List active Growth or Enterprise accounts with 6 or more support tickets.',
        sql: `SELECT account_id, plan_tier, monthly_mrr, support_tickets, onboarding_pct\nFROM dataset\nWHERE churn_status = 'Retained' AND support_tickets >= 6\nORDER BY monthly_mrr DESC\nLIMIT 15`,
      },
    ],
    defaultHypothesis: {
      metricCol: 'support_tickets',
      groupCol: 'churn_status',
      groupA: 'Retained',
      groupB: 'Churned',
    },
    defaultRegression: {
      xCol: 'seats',
      yCol: 'monthly_mrr',
    },
    defaultAnomalyCol: 'monthly_mrr',
  };
}

function buildEcommerceDataset(): DatasetRecord {
  const rng = createRng(8819);
  const categories = ['Home Audio', 'Workspace', 'Kitchen', 'Apparel'] as const;
  const regions = ['West', 'Northeast', 'Midwest', 'South'] as const;
  const devices = ['Mobile Web', 'Desktop', 'iOS App'] as const;

  const rows: DataRow[] = [];

  for (let i = 1; i <= 150; i += 1) {
    const variant = i % 2 === 0 ? 'Free_Shipping_75' : 'Control';
    const category = categories[Math.floor(rng() * categories.length)];
    const region = regions[Math.floor(rng() * regions.length)];
    const device = devices[Math.floor(rng() * devices.length)];

    const baseBasket =
      category === 'Home Audio' ? 148 : category === 'Workspace' ? 118 : category === 'Kitchen' ? 84 : 66;
    const treatmentLift = variant === 'Free_Shipping_75' ? 28.5 : 0;
    const itemsCount = Math.max(1, Math.round(normal(rng, variant === 'Free_Shipping_75' ? 3.2 : 2.3, 0.9)));

    let orderValue = Math.max(
      24,
      Math.round((baseBasket + treatmentLift + itemsCount * 11 + normal(rng, 0, 18)) * 100) / 100
    );

    const discountPct =
      region === 'South'
        ? Math.max(0, Math.min(35, Math.round(normal(rng, 16, 6))))
        : Math.max(0, Math.min(30, Math.round(normal(rng, 8, 5))));

    const shippingDays = Math.max(1, Math.round(normal(rng, region === 'Midwest' ? 4.8 : 3.1, 1.2)));
    const grossMargin = Math.round(orderValue * (0.44 - discountPct / 100) * 100) / 100;
    const returned = rng() < (shippingDays >= 6 || category === 'Apparel' ? 0.24 : 0.07) ? 'Returned' : 'Kept';

    if (i === 42) orderValue = 485.5;
    if (i === 112) orderValue = 462.0;

    rows.push({
      order_id: `ORD-${String(5000 + i)}`,
      ab_variant: variant,
      category,
      region,
      device,
      items_count: itemsCount,
      discount_pct: discountPct,
      order_value: orderValue,
      gross_margin: grossMargin,
      shipping_days: shippingDays,
      return_status: returned,
    });
  }

  return {
    id: 'ecommerce-ab',
    name: 'E-Commerce A/B Pricing Experiment',
    fileName: 'ecommerce_orders.csv',
    domain: 'Growth & Experimentation',
    description:
      '150 checkout orders from a randomized Free Shipping ($75 threshold) A/B experiment measuring basket size, discount dilution, and gross margin.',
    columns: [
      'order_id',
      'ab_variant',
      'category',
      'region',
      'device',
      'items_count',
      'discount_pct',
      'order_value',
      'gross_margin',
      'shipping_days',
      'return_status',
    ],
    rows,
    starterQueries: [
      {
        id: 'e1',
        title: 'A/B experiment conversion & AOV lift',
        question: 'Compare average order value, basket items, and gross margin across A/B test variants.',
        sql: `SELECT ab_variant, COUNT(*) AS orders, ROUND(AVG(order_value), 2) AS avg_order_value, ROUND(AVG(gross_margin), 2) AS avg_margin\nFROM dataset\nGROUP BY ab_variant`,
      },
      {
        id: 'e2',
        title: 'Category revenue & discount mix',
        question: 'Rank product categories by total revenue and average discount rate.',
        sql: `SELECT category, COUNT(*) AS orders, ROUND(SUM(order_value), 0) AS total_revenue, ROUND(AVG(discount_pct), 1) AS avg_discount_pct\nFROM dataset\nGROUP BY category\nORDER BY total_revenue DESC`,
      },
      {
        id: 'e3',
        title: 'Regional margin erosion audit',
        question: 'Compare average discount rate and gross margin by region.',
        sql: `SELECT region, ROUND(AVG(discount_pct), 1) AS avg_discount, ROUND(AVG(gross_margin), 2) AS avg_margin, ROUND(AVG(shipping_days), 1) AS avg_ship_days\nFROM dataset\nGROUP BY region\nORDER BY avg_margin DESC`,
      },
    ],
    defaultHypothesis: {
      metricCol: 'order_value',
      groupCol: 'ab_variant',
      groupA: 'Control',
      groupB: 'Free_Shipping_75',
    },
    defaultRegression: {
      xCol: 'order_value',
      yCol: 'gross_margin',
    },
    defaultAnomalyCol: 'order_value',
  };
}

function buildSupplyChainDataset(): DatasetRecord {
  const rng = createRng(2104);
  const warehouses = ['Chicago Hub', 'Rotterdam Port', 'Singapore Hub', 'Dallas Central'] as const;
  const suppliers = ['Nordic Components', 'Pacific Precision', 'Apex Foundry', 'Meridian Logistics'] as const;
  const tiers = ['Tier 1', 'Tier 2'] as const;

  const rows: DataRow[] = [];

  for (let i = 1; i <= 100; i += 1) {
    const warehouse = warehouses[Math.floor(rng() * warehouses.length)];
    const supplier = suppliers[Math.floor(rng() * suppliers.length)];
    const tier = supplier === 'Nordic Components' || supplier === 'Pacific Precision' ? tiers[0] : tiers[1];

    const baseLead = supplier === 'Apex Foundry' ? 19.5 : tier === 'Tier 1' ? 8.4 : 13.2;
    let leadTimeDays = Math.max(3, Math.round(normal(rng, baseLead, 3.1) * 10) / 10);
    const unitCost = Math.max(12, Math.round(normal(rng, tier === 'Tier 1' ? 68 : 49, 14) * 100) / 100);
    const orderQty = Math.max(50, Math.round(normal(rng, 420, 140)));
    const defectRatePct = Math.max(
      0.1,
      Math.round(normal(rng, supplier === 'Apex Foundry' ? 4.8 : 1.4, 0.9) * 100) / 100
    );
    const stockoutDays = Math.max(0, Math.round(Math.max(0, leadTimeDays - 11) * 0.65 + normal(rng, 0.4, 0.8)));
    const freightCost = Math.round((orderQty * 1.35 + leadTimeDays * 28 + normal(rng, 120, 60)) * 100) / 100;

    if (i === 28) leadTimeDays = 41.5;
    if (i === 77) leadTimeDays = 38.0;

    rows.push({
      shipment_id: `SHP-${String(3000 + i)}`,
      warehouse,
      supplier,
      supplier_tier: tier,
      order_qty: orderQty,
      unit_cost: unitCost,
      lead_time_days: leadTimeDays,
      defect_rate_pct: defectRatePct,
      stockout_days: stockoutDays,
      freight_cost: freightCost,
    });
  }

  return {
    id: 'supply-chain',
    name: 'Supply Chain Lead Time & Quality',
    fileName: 'supply_chain_ops.csv',
    domain: 'Operations & Logistics',
    description:
      '100 international replenishment shipments tracking supplier lead times, defect rates, freight expenditure, and downstream stockout days.',
    columns: [
      'shipment_id',
      'warehouse',
      'supplier',
      'supplier_tier',
      'order_qty',
      'unit_cost',
      'lead_time_days',
      'defect_rate_pct',
      'stockout_days',
      'freight_cost',
    ],
    rows,
    starterQueries: [
      {
        id: 's1',
        title: 'Supplier reliability scorecard',
        question: 'Compare average lead time, defect rate, and stockout days across suppliers.',
        sql: `SELECT supplier, COUNT(*) AS shipments, ROUND(AVG(lead_time_days), 1) AS avg_lead_days, ROUND(AVG(defect_rate_pct), 2) AS avg_defect_pct\nFROM dataset\nGROUP BY supplier\nORDER BY avg_lead_days DESC`,
      },
      {
        id: 's2',
        title: 'Warehouse freight spend',
        question: 'Total freight spend and average order quantity by warehouse.',
        sql: `SELECT warehouse, COUNT(*) AS shipments, ROUND(SUM(freight_cost), 0) AS total_freight, ROUND(AVG(stockout_days), 1) AS avg_stockouts\nFROM dataset\nGROUP BY warehouse\nORDER BY total_freight DESC`,
      },
    ],
    defaultHypothesis: {
      metricCol: 'lead_time_days',
      groupCol: 'supplier_tier',
      groupA: 'Tier 1',
      groupB: 'Tier 2',
    },
    defaultRegression: {
      xCol: 'lead_time_days',
      yCol: 'stockout_days',
    },
    defaultAnomalyCol: 'lead_time_days',
  };
}

export const SAMPLE_DATASETS: DatasetRecord[] = [
  buildSaasDataset(),
  buildEcommerceDataset(),
  buildSupplyChainDataset(),
];
