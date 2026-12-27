export interface CostEstimatorInputs {
  monthlyNdrVolume: number;
  baselineRtoPct: number;
  rtoCostInr: number;
  aiReachPct: number;
  rescueRatePct: number;
  geminiFallbackPct: number;
  avgCostPerLlmCallInr: number;
  whatsappMsgCostInr: number;
  messagesPerConversation: number;
}

export interface CostEstimatorOutputs {
  contactedCount: number;
  aiRescuedShipments: number;
  baselineRtoCount: number;
  projectedRtoCount: number;
  projectedRtoPct: number;
  rtoAvoided: number;
  monthlyGrossSavingsInr: number;
  monthlyLlmCostInr: number;
  monthlyMessagingCostInr: number;
  monthlyTotalCostInr: number;
  netMonthlySavingsInr: number;
  annualizedNetSavingsInr: number;
  costPerRescuedInr: number;
  meetsTargetCost: boolean;
  meetsTargetRto: boolean;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function calculatePilotEconomics(inputs: CostEstimatorInputs): CostEstimatorOutputs {
  const volume = Math.max(0, Math.round(clamp(inputs.monthlyNdrVolume, 0, 1_000_000)));
  const baselineRtoPct = clamp(inputs.baselineRtoPct, 0, 100);
  const rtoCostInr = Math.max(0, clamp(inputs.rtoCostInr, 0, 2000));
  const aiReachPct = clamp(inputs.aiReachPct, 0, 100);
  const rescueRatePct = clamp(inputs.rescueRatePct, 0, 100);
  const geminiFallbackPct = clamp(inputs.geminiFallbackPct, 0, 100);
  const avgCostPerLlmCallInr = Math.max(0, clamp(inputs.avgCostPerLlmCallInr, 0, 50));
  const whatsappMsgCostInr = Math.max(0, clamp(inputs.whatsappMsgCostInr, 0, 20));
  const messagesPerConversation = Math.max(0, clamp(inputs.messagesPerConversation, 0, 30));

  const contactedCount = Math.round((volume * aiReachPct) / 100);
  const aiRescuedShipments = Math.round((contactedCount * rescueRatePct) / 100);
  const baselineRtoCount = Math.round((volume * baselineRtoPct) / 100);
  const rtoAvoided = Math.min(baselineRtoCount, Math.round((aiRescuedShipments * baselineRtoPct) / 100));
  const projectedRtoCount = Math.max(0, baselineRtoCount - rtoAvoided);
  const projectedRtoPct = volume > 0 ? Number(((projectedRtoCount / volume) * 100).toFixed(1)) : 0;

  const llmCalls = (contactedCount * geminiFallbackPct) / 100;
  const monthlyLlmCostInr = llmCalls * avgCostPerLlmCallInr;
  const monthlyMessagingCostInr = contactedCount * messagesPerConversation * whatsappMsgCostInr;
  const monthlyTotalCostInr = monthlyLlmCostInr + monthlyMessagingCostInr;

  const monthlyGrossSavingsInr = rtoAvoided * rtoCostInr;
  const netMonthlySavingsInr = monthlyGrossSavingsInr - monthlyTotalCostInr;
  const annualizedNetSavingsInr = netMonthlySavingsInr * 12;
  const costPerRescuedInr = aiRescuedShipments > 0 ? monthlyTotalCostInr / aiRescuedShipments : 0;

  return {
    contactedCount,
    aiRescuedShipments,
    baselineRtoCount,
    projectedRtoCount,
    projectedRtoPct,
    rtoAvoided,
    monthlyGrossSavingsInr: Math.round(monthlyGrossSavingsInr),
    monthlyLlmCostInr: Number(monthlyLlmCostInr.toFixed(2)),
    monthlyMessagingCostInr: Math.round(monthlyMessagingCostInr),
    monthlyTotalCostInr: Number(monthlyTotalCostInr.toFixed(2)),
    netMonthlySavingsInr: Math.round(netMonthlySavingsInr),
    annualizedNetSavingsInr: Math.round(annualizedNetSavingsInr),
    costPerRescuedInr: Number(costPerRescuedInr.toFixed(2)),
    meetsTargetCost: aiRescuedShipments > 0 && costPerRescuedInr < 10,
    meetsTargetRto: projectedRtoPct < 24,
  };
}
