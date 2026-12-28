import { longDate } from '@/lib/format';

interface Props {
  client_name: string;
  company_name: string;
  salesperson_name: string;
  date_of_call: string | null;
}

/** The top of the document, matching the first page of the PDF. */
export function ProposalHeading({ client_name, company_name, salesperson_name, date_of_call }: Props) {
  return (
    <header className="doc-head">
      <p className="brand">Koya Talent</p>
      <h1>Proposal for {company_name}</h1>
      <p className="muted">
        Prepared for {client_name}<br />
        Prepared by {salesperson_name}
        {date_of_call && <><br />Following our call on {longDate(date_of_call)}</>}
      </p>
    </header>
  );
}
