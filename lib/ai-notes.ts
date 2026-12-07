import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { AiField } from '@/lib/fan-notes';

// Eigene KI-Zusammenfassung eines Fan-Chats (Ersatz für OM AI Tools → Notes, das keine API hat).
// Läuft nur serverseitig; der Key liegt nur in Vercel (ANTHROPIC_API_KEY).
export const AI_MODEL = 'claude-opus-5-5';

export class AiNotConfigured extends Error {}
export class AiRefused extends Error {}

const Output = z.object({
  summary: z.string(),
  fields: z.array(z.object({ label: z.string(), value: z.string() })),
});

const SYSTEM = `You write CRM notes for the chat team of an OnlyFans agency. The creators have agreed that their chats are summarised for this purpose.
You get one chat between a creator account (written by the team) and one fan, oldest message first, times in Europe/Berlin.
Write what a chatter needs to continue the conversation well: facts the fan told about himself, what he likes, what he bought, what was promised, and what to talk about next.
Rules:
- Only use facts from the chat. Never guess. If a field is not in the chat, return an empty string for it.
- Mass messages and auto messages went to many fans: use them only to see what the fan answered to.
- Keep values short (a few words to one sentence). English.
- summary: 2-4 sentences on the relationship so far and the current state of the chat.
- fields: one entry for every label you are given, in the same order, with exactly that label.`;

export async function summarizeChat(input: {
  transcript: string;
  creator: string;
  fan: string;
  fields: { label: string; hint: string }[];
}): Promise<{ summary: string; fields: AiField[]; model: string }> {
  if (!process.env.ANTHROPIC_API_KEY) throw new AiNotConfigured('ANTHROPIC_API_KEY is not set in Vercel');
  const client = new Anthropic();
  const fieldList = input.fields.map(f => `- ${f.label}${f.hint ? ` (${f.hint})` : ''}`).join('\n');
  const response = await client.beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: betaZodOutputFormat(Output) },
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: `Creator: ${input.creator}\nFan: ${input.fan}\n\nFields:\n${fieldList}\n\n<chat>\n${input.transcript}\n</chat>`,
    }],
  });
  if (response.stop_reason === 'refusal') throw new AiRefused('The AI declined to summarise this chat');
  const parsed = response.parsed_output;
  if (!parsed) throw new Error('The AI answer could not be read');
  return { summary: parsed.summary, fields: parsed.fields, model: response.model };
}
