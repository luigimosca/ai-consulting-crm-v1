import React from 'react';
import { Sidebar } from '@/components/crm/Sidebar';
import { getCurrentUser } from '@/lib/auth';
import { CallLogHost } from '@/components/crm/CallTracker';
import { InstallApp } from '@/components/crm/InstallApp';
import { AccessProvider } from '@/components/crm/AccessContext';

export default async function CrmLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#070a12] text-slate-100">
      {/* Sidebar (Desktop Sticky & Mobile Drawer/Bars) */}
      <Sidebar user={user} />

      {/* Main Content Area */}
      <main className="min-w-0 flex-1 p-3.5 sm:p-5 lg:p-6 overflow-y-auto w-full max-w-full pb-24 md:pb-6">
        <div className="max-w-[1680px] mx-auto w-full">
          <AccessProvider limited={!!user?.limitedAccess}>{children}</AccessProvider>
        </div>
      </main>
      {user && <CallLogHost />}
      {user && <InstallApp />}
    </div>
  );
}
