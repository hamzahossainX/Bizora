import type { Metadata } from 'next';
import { HomeContentEditor } from '@/components/admin/content/HomeContentEditor';

export const metadata: Metadata = {
  title: 'Home page',
};

export default function AdminHomePage() {
  return <HomeContentEditor />;
}
