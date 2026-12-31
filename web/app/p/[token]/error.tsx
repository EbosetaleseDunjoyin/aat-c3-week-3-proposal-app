'use client';
import { Notice } from '@/components/notice';
import { Button } from '@/components/ui/button';

export default function Failed() {
  return (
    <Notice title="The proposal did not load">
      <p>This is a problem on our side. Reload the page in a minute to try again.</p>
      <Button variant="outline" onClick={() => location.reload()}>Reload</Button>
    </Notice>
  );
}
