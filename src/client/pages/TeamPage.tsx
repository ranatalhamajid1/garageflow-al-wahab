import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { KeyRound, Plus } from 'lucide-react';
import type { UserRole } from '../../shared/types.js';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatRoleLabel } from '../lib/format.js';
import { ErrorBanner, LoadingPanel, PageHeader } from '../components/PageHeader.js';

type TeamMember = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  is_active: number;
};

export function TeamPage() {
  const { can } = useAuth();
  const isOwner = can('owner');

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('mechanic');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [pwdTarget, setPwdTarget] = useState<TeamMember | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ items: TeamMember[] }>('/api/team');
      setMembers(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load workshop team.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      await api.post('/api/team', {
        name,
        email,
        phone: phone.trim() || null,
        role,
        password,
      });
      setAddOpen(false);
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setNotice('Team member added.');
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Unable to add team member.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (member: TeamMember) => {
    try {
      await api.patch(`/api/team/${member.id}`, { is_active: member.is_active === 0 });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not update member status.');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!pwdTarget) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await api.post(`/api/team/${pwdTarget.id}/reset-password`, { password: newPassword });
      setPwdTarget(null);
      setNewPassword('');
      setNotice(`Password reset for ${pwdTarget.name}. Active sessions revoked.`);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack gap={4}>
      <PageHeader
        title="Workshop Team & Roles"
        subtitle="Manage Owner, Service Advisor, Mechanic, and Cashier accounts and role permissions."
        actions={
          isOwner ? (
            <Button
              label="Add Team Member"
              variant="primary"
              size="sm"
              icon={<Plus size={14} />}
              onClick={() => {
                setFormError(null);
                setAddOpen(true);
              }}
            />
          ) : null
        }
      />

      {notice ? (
        <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      {loading ? (
        <LoadingPanel label="Loading team members..." />
      ) : (
        <Section padding={2}>
          <Table
            data={members}
            idKey="id"
            density="balanced"
            columns={[
              {
                key: 'name',
                header: 'Staff Member',
                renderCell: (m) => (
                  <VStack gap={0}>
                    <Text weight="medium" size="sm">
                      {m.name}
                    </Text>
                    <Text type="supporting" size="xsm" color="secondary">
                      {m.email}
                    </Text>
                  </VStack>
                ),
              },
              {
                key: 'phone',
                header: 'Phone',
                renderCell: (m) => <Text>{m.phone || '—'}</Text>,
              },
              {
                key: 'role',
                header: 'Role',
                renderCell: (m) => <Text>{formatRoleLabel(m.role)}</Text>,
              },
              {
                key: 'is_active',
                header: 'Status',
                renderCell: (m) => (
                  <Text type="supporting" color={m.is_active ? 'primary' : 'secondary'}>
                    {m.is_active ? 'Active' : 'Suspended'}
                  </Text>
                ),
              },
              ...(isOwner
                ? [
                    {
                      key: 'actions',
                      header: 'Actions',
                      align: 'end' as const,
                      renderCell: (m: TeamMember) => (
                        <HStack gap={1} hAlign="end">
                          <Button
                            label="Reset Password"
                            size="sm"
                            variant="ghost"
                            icon={<KeyRound size={13} />}
                            onClick={() => {
                              setFormError(null);
                              setPwdTarget(m);
                            }}
                          />
                          <Button
                            label={m.is_active ? 'Suspend' : 'Activate'}
                            size="sm"
                            variant="secondary"
                            onClick={() => handleToggleActive(m)}
                          />
                        </HStack>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Section>
      )}

      <Dialog isOpen={addOpen} onOpenChange={setAddOpen} width={460} purpose="form">
        <form onSubmit={handleCreate}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Add Team Member</Heading>
            {formError ? <Banner status="error" title={formError} /> : null}
            <TextInput label="Full Name" value={name} onChange={setName} isRequired />
            <TextInput label="Email" type="email" value={email} onChange={setEmail} isRequired />
            <TextInput label="Phone" type="tel" isOptional value={phone} onChange={setPhone} />
            <Selector
              label="Role"
              value={role}
              onChange={(v) => setRole((v as UserRole) || 'mechanic')}
              options={[
                { value: 'service_advisor', label: 'Service Advisor' },
                { value: 'mechanic', label: 'Mechanic / Technician' },
                { value: 'cashier', label: 'Cashier' },
                { value: 'owner', label: 'Owner / Admin' },
              ]}
            />
            <TextInput
              label="Initial Strong Password (10+ chars: upper, lower, digit, symbol)"
              type="password"
              value={password}
              onChange={setPassword}
              isRequired
            />
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setAddOpen(false)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Adding...' : 'Create Account'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>

      <Dialog
        isOpen={pwdTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPwdTarget(null);
        }}
        width={420}
        purpose="form"
      >
        <form onSubmit={handleResetPassword}>
          <VStack gap={3} padding={4}>
            <Heading level={2}>Reset Staff Password</Heading>
            <Text type="supporting" color="secondary">
              {pwdTarget?.name} ({pwdTarget?.email})
            </Text>
            {formError ? <Banner status="error" title={formError} /> : null}
            <TextInput
              label="New Strong Password (10+ chars: upper, lower, digit, symbol)"
              type="password"
              value={newPassword}
              onChange={setNewPassword}
              isRequired
            />
            <HStack hAlign="end" gap={2}>
              <Button label="Cancel" variant="secondary" onClick={() => setPwdTarget(null)} />
              <Button
                type="submit"
                variant="primary"
                label={submitting ? 'Updating...' : 'Reset Password'}
                isLoading={submitting}
              />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}
