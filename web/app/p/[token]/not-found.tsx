import { Notice } from '@/components/notice';

export default function NotAvailable() {
  return (
    <Notice title="This proposal is not available">
      <p>Check that you opened the whole link from your email. If it still does not work, reply to that email and we will help.</p>
    </Notice>
  );
}
