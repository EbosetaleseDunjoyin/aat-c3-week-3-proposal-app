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
    <header className="grid gap-3">
      <p className="mb-3 font-semibold text-primary">Koya Talent</p>
      <h1 className="sm:text-4xl">Proposal for {company_name}</h1>
      <p className="text-muted-foreground">
        Prepared for {client_name}<br />
        Prepared by {salesperson_name}
        {date_of_call && <><br />Following our call on {longDate(date_of_call)}</>}
      </p>
    </header>
  );
}
