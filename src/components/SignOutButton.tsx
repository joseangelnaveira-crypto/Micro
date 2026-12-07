'use client';

import { Button } from '@/components/ui/button';
import { LogOut } from 'lucide-react';
import { signOutAndClear } from '@/lib/sign-out';

export default function SignOutButton({ label = 'Cerrar sesión' }: { label?: string }) {
  return (
    <Button type="button" variant="ghost" size="auto" onClick={() => signOutAndClear()}>
      <LogOut className="size-4" />
      {label}
    </Button>
  );
}
