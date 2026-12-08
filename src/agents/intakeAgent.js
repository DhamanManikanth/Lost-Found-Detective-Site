import { analyzeItemWithAI } from '../services/geminiService.js';

/**
 * Vision & Intake Agent: analyzes uploaded photo + metadata and enriches the item record.
 */
export async function runIntakeAgent({ store, input }) {
  const aiAnalysis = await analyzeItemWithAI({
    imageDataUrl: input.imageDataUrl,
    title: input.title,
    description: input.description,
    category: input.category,
    color: input.color
  });

  const item = {
    id: store.generateId(input.type === 'lost' ? 'item-lost' : 'item-found'),
    ...input,
    status: 'open',
    aiAnalysis,
    createdAt: new Date().toISOString()
  };

  store.addItem(item);
  store.addAgentLog({
    agent: 'Visual Review',
    action: `Reviewed ${item.type} report: "${item.title}"`,
    detail: `Identified as ${aiAnalysis.detectedCategory}${aiAnalysis.colors.length ? ` (${aiAnalysis.colors.join(', ')})` : ''}.`
  });

  return item;
}
