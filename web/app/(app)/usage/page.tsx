'use client';
import { Panel } from '@/components/panel';
import { Bars, Figures, Report } from '@/components/report';
import type { ClaudeReport } from '@/lib/types';

const KIND: Record<string, string> = { read: 'Filling in from a file', generate: 'Writing a proposal', regenerate: 'Rewriting a section' };

/** A use costs less than a cent, so small amounts need more digits to say anything. */
const money = (usd: number) => `$${usd.toFixed(usd > 0 && usd < 1 ? 3 : 2)}`;
const many = (n: number) => n.toLocaleString('en-GB', { notation: 'compact', maximumFractionDigits: 1 });
const times = (n: number) => `${n} ${n === 1 ? 'use' : 'uses'}`;

export default function Usage() {
  const bars = (rows: ClaudeReport['people']) => <Bars rows={rows.map((r) => ({ name: KIND[r.name] ?? r.name, value: r.cost, text: `${money(r.cost)}, ${times(r.uses)}` }))} />;
  return (
    <Report<ClaudeReport> title="Claude usage" about="An estimate from the length of what Claude read and wrote, at the prices of December 2026. Counted from the day this page was added." path="/reports/claude">
      {(r) => (
        <>
          <Figures list={[
            { label: 'Estimated cost', value: money(r.cost), note: 'US dollars' },
            { label: 'Uses', value: r.uses, note: r.uses ? `${money(r.cost / r.uses)} each` : undefined },
            { label: 'Read', value: many(r.input_tokens), note: 'tokens' },
            { label: 'Written', value: many(r.output_tokens), note: 'tokens' },
          ]} />
          {r.unpriced > 0 && <p role="note" className="rounded-lg bg-highlighter/25 px-4 py-3 text-sm dark:bg-highlighter/15">{times(r.unpriced)} went to a model whose price this app does not know, so the cost is higher than it says here.</p>}
          {r.uses === 0 ? <Panel id="none" title="No uses in this period"><p>It counts each time Claude reads a file, writes a proposal or rewrites a section.</p></Panel> : (
            <div className="grid items-start gap-6 md:grid-cols-2">
              <Panel id="people" title="By person">{bars(r.people)}</Panel>
              <Panel id="kinds" title="By kind of work">{bars(r.kinds)}</Panel>
            </div>
          )}
          <Panel id="credit" title="Claude credit">
            {/* Anthropic has no API for the balance, so this links to the page that shows it */}
            <p>
              See what is left, what was billed, or add more, on the{' '}
              <a className="font-medium text-primary underline underline-offset-4" href="https://platform.claude.com/spending/billing" target="_blank" rel="noreferrer">Claude billing page</a>.
              You need a sign-in for Koya’s Claude Console account.
            </p>
            <p className="text-muted-foreground">Turn on auto-reload there, so writing proposals does not stop when the credit runs out.</p>
          </Panel>
        </>
      )}
    </Report>
  );
}
