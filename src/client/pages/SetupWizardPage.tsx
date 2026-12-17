import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { CheckCircle2, Plus, Trash2, Wrench } from 'lucide-react';
import { ApiClientError, api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { BrushstrokeRule, ParticleHeaderBanner } from '../components/MotionPrimitives.js';
import { LoadingPanel } from '../components/PageHeader.js';

const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

type Weekday = (typeof WEEKDAYS)[number];

const SERVICE_CATEGORIES = [
  'Periodic Maintenance',
  'Motorcycle Service',
  'Brakes',
  'Diagnostics',
  'AC & Cooling',
  'Suspension',
] as const;

const INVENTORY_CATEGORIES = ['Lubricants', 'Filters', 'Brakes', 'Ignition'] as const;

type DraftStaff = {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: 'service_advisor' | 'mechanic' | 'cashier';
  password: string;
};

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      reject(new Error('Please select a PNG, JPEG, or WebP image file.'));
      return;
    }
    if (file.size > 256 * 1024) {
      reject(new Error('Workshop logo must be 256 KB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected logo file.'));
    reader.readAsDataURL(file);
  });
}

function checkPasswordRules(pwd: string) {
  return {
    length: pwd.length >= 10,
    upper: /[A-Z]/.test(pwd),
    lower: /[a-z]/.test(pwd),
    digit: /[0-9]/.test(pwd),
    symbol: /[^A-Za-z0-9]/.test(pwd),
  };
}

export function SetupWizardPage() {
  const { user, needsSetup, loading, refreshAuth } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Step 1: Workshop profile
  const [workshopName, setWorkshopName] = useState('');
  const [brandTagline, setBrandTagline] = useState('Powered by GarageFlow');
  const [city, setCity] = useState('Multan');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [workshopEmail, setWorkshopEmail] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [currency, setCurrency] = useState('PKR');
  const [timezone, setTimezone] = useState('Asia/Karachi');
  const [supportsMotorcycles, setSupportsMotorcycles] = useState(false);
  const [profileVerified, setProfileVerified] = useState(false);
  const [uiLang, setUiLang] = useState<'en' | 'ur'>('en');
  const [msgLang, setMsgLang] = useState<'en' | 'ur'>('en');

  // Step 2: Owner account
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerConfirm, setOwnerConfirm] = useState('');

  // Step 3: Hours, Holidays, Tax & Numbering
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('19:00');
  const [weeklyHolidays, setWeeklyHolidays] = useState<Weekday[]>(['sunday']);
  const [slotMinutes, setSlotMinutes] = useState('60');
  const [maxConcurrent, setMaxConcurrent] = useState('3');
  const [taxLabel, setTaxLabel] = useState('PST');
  const [taxPercent, setTaxPercent] = useState('16');
  const [dueDays, setDueDays] = useState('7');
  const [jobPrefix, setJobPrefix] = useState('JC');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [estimatePrefix, setEstimatePrefix] = useState('EST');
  const [jobNext, setJobNext] = useState('1');
  const [invoiceNext, setInvoiceNext] = useState('1');
  const [estimateNext, setEstimateNext] = useState('1');

  // Step 4: Initial Staff & Starter Catalog
  const [staffList, setStaffList] = useState<DraftStaff[]>([]);
  const [serviceCats, setServiceCats] = useState<string[]>([
    'Periodic Maintenance',
    'Motorcycle Service',
    'Brakes',
  ]);
  const [inventoryCats, setInventoryCats] = useState<string[]>(['Lubricants', 'Filters']);

  if (loading) {
    return <LoadingPanel label="Checking workshop initialization..." />;
  }
  if (!needsSetup) {
    return <Navigate to={user ? '/' : '/login'} replace />;
  }

  const pwdChecks = checkPasswordRules(ownerPassword);
  const pwdStrong = Object.values(pwdChecks).every(Boolean);

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataUrl(file);
      setLogoDataUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid logo image.');
    }
  };

  const toggleHoliday = (day: Weekday, checked: boolean) => {
    setWeeklyHolidays((prev) =>
      checked ? (prev.includes(day) ? prev : [...prev, day]) : prev.filter((d) => d !== day)
    );
  };

  const toggleItem = (list: string[], setList: (v: string[]) => void, key: string, on: boolean) => {
    setList(on ? (list.includes(key) ? list : [...list, key]) : list.filter((x) => x !== key));
  };

  const addStaffRow = () => {
    setStaffList((prev) => [
      ...prev,
      {
        id: Date.now() + prev.length,
        name: '',
        email: '',
        phone: '',
        role: 'mechanic',
        password: '',
      },
    ]);
  };

  const updateStaffRow = (id: number, patch: Partial<DraftStaff>) => {
    setStaffList((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const loadAlWahabPreliminaryDraft = () => {
    setWorkshopName('Al Wahab Workshop');
    setBrandTagline('Powered by GarageFlow');
    setCity('Multan');
    setCurrency('PKR');
    setTimezone('Asia/Karachi');
    setServiceCats(['Periodic Maintenance', 'Brakes', 'Diagnostics', 'AC & Cooling', 'Suspension']);
    setInventoryCats(['Lubricants', 'Filters', 'Brakes']);
    setProfileVerified(false);
    setError(null);
  };

  const validateStepAndAdvance = () => {
    setError(null);
    if (step === 1) {
      if (workshopName.trim().length < 2 || address.trim().length < 4 || phone.trim().length < 7) {
        setError('Please enter workshop name, full address, and a valid contact phone number.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (ownerName.trim().length < 2 || !ownerEmail.includes('@')) {
        setError('Please enter the owner full name and valid login email.');
        return;
      }
      if (!pwdStrong) {
        setError(
          'Owner password must be at least 10 characters with uppercase, lowercase, number, and symbol.'
        );
        return;
      }
      if (ownerPassword !== ownerConfirm) {
        setError('Owner password confirmation does not match.');
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      setStep(4);
    }
  };

  const handleInitialize = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    for (const s of staffList) {
      if (!s.name.trim() || !s.email.includes('@') || !s.password) {
        setError('Complete all fields (including strong password) for each added staff member or remove incomplete rows.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const operatingHours: Record<string, { open: string; close: string }> = {};
      for (const day of WEEKDAYS) {
        operatingHours[day] = { open: openTime || '09:00', close: closeTime || '19:00' };
      }

      await api.post('/api/setup/initialize', {
        workshop: {
          name: workshopName.trim(),
          brand_tagline: brandTagline.trim() || 'Powered by GarageFlow',
          city: city.trim() || 'Multan',
          address: address.trim(),
          phone: phone.trim(),
          email: workshopEmail.trim() || null,
          logo_data_url: logoDataUrl,
          currency: currency.trim() || 'PKR',
          timezone: timezone.trim() || 'Asia/Karachi',
          ui_language: uiLang,
          message_language: msgLang,
          supports_motorcycles: supportsMotorcycles,
          profile_verified_by_owner: profileVerified,
          tax_label: taxLabel.trim() || 'PST',
          tax_rate_bps: Math.round((Number.parseFloat(taxPercent || '0') || 0) * 100),
          invoice_due_days: Number.parseInt(dueDays || '7', 10) || 7,
          job_prefix: jobPrefix.trim().toUpperCase() || 'JC',
          invoice_prefix: invoicePrefix.trim().toUpperCase() || 'INV',
          estimate_prefix: estimatePrefix.trim().toUpperCase() || 'EST',
          job_next_number: Math.max(1, Number.parseInt(jobNext || '1', 10) || 1),
          invoice_next_number: Math.max(1, Number.parseInt(invoiceNext || '1', 10) || 1),
          estimate_next_number: Math.max(1, Number.parseInt(estimateNext || '1', 10) || 1),
          appointment_slot_minutes: Math.max(15, Number.parseInt(slotMinutes || '60', 10) || 60),
          max_concurrent_bookings: Math.max(1, Number.parseInt(maxConcurrent || '3', 10) || 3),
          operating_hours: operatingHours,
          weekly_holidays: weeklyHolidays,
        },
        owner: {
          name: ownerName.trim(),
          email: ownerEmail.trim(),
          phone: ownerPhone.trim() || null,
          password: ownerPassword,
        },
        staff: staffList.map((s) => ({
          name: s.name.trim(),
          email: s.email.trim(),
          phone: s.phone.trim() || null,
          role: s.role,
          password: s.password,
        })),
        starterServiceCategories: serviceCats,
        starterInventoryCategories: inventoryCats,
      });

      await refreshAuth();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to complete workshop setup.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack padding={4} minHeight="100dvh" hAlign="center" className="gf-grain-reveal">
      <VStack gap={4} width="100%" maxWidth={780}>
        <ParticleHeaderBanner padding={4}>
          <HStack gap={2} vAlign="center">
            <Wrench size={20} />
            <Heading level={1}>GarageFlow Workshop Onboarding</Heading>
          </HStack>
          <BrushstrokeRule width={200} />
          <Text type="supporting" color="secondary">
            Step {step} of 4 — Configure your real workshop profile, owner account, operating hours, and starter catalog.
          </Text>
        </ParticleHeaderBanner>

        <Grid columns={{ minWidth: 140, max: 4 }} gap={2}>
          {[
            { num: 1, label: '1. Workshop Identity' },
            { num: 2, label: '2. Owner Account' },
            { num: 3, label: '3. Hours & Tax' },
            { num: 4, label: '4. Team & Catalog' },
          ].map((item) => (
            <Card key={item.num} padding={2} variant={step === item.num ? 'orange' : 'default'}>
              <Text
                size="sm"
                weight={step === item.num ? 'semibold' : 'normal'}
                color={step === item.num ? 'primary' : 'secondary'}
              >
                {item.label}
              </Text>
            </Card>
          ))}
        </Grid>

        {error ? <Banner status="error" title={error} /> : null}

        <Section padding={5}>
          <form onSubmit={handleInitialize}>
            {step === 1 ? (
              <VStack gap={4}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                  <Heading level={2}>Workshop Profile &amp; Branding</Heading>
                  <Button
                    label="Load Al Wahab (Multan) Draft"
                    size="sm"
                    variant="secondary"
                    onClick={loadAlWahabPreliminaryDraft}
                  />
                </HStack>
                <Banner
                  status="info"
                  title="Owner Verification Required"
                  description="Preliminary public info is never auto-published. Enter and verify the exact workshop address, telephone, hours, motorcycle support, and staff credentials."
                />
                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <TextInput
                    label="Workshop Business Name"
                    value={workshopName}
                    onChange={setWorkshopName}
                    placeholder="e.g. Al Wahab Workshop"
                    isRequired
                  />
                  <TextInput
                    label="Application Tagline"
                    value={brandTagline}
                    onChange={setBrandTagline}
                    placeholder="Powered by GarageFlow"
                  />
                </Grid>
                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <TextInput
                    label="City"
                    value={city}
                    onChange={setCity}
                    placeholder="Lahore"
                    isRequired
                  />
                  <TextInput
                    label="Primary Contact Phone"
                    type="tel"
                    value={phone}
                    onChange={setPhone}
                    placeholder="0300-1234567"
                    isRequired
                  />
                </Grid>
                <TextInput
                  label="Workshop Address"
                  value={address}
                  onChange={setAddress}
                  placeholder="Street, Sector / Block, Landmark"
                  isRequired
                />
                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <TextInput
                    label="Workshop Email"
                    type="email"
                    isOptional
                    value={workshopEmail}
                    onChange={setWorkshopEmail}
                  />
                  <HStack gap={2}>
                    <VStack width={120}>
                      <TextInput
                        label="Currency"
                        value={currency}
                        onChange={setCurrency}
                        isRequired
                      />
                    </VStack>
                    <VStack width={180}>
                      <TextInput
                        label="Timezone"
                        value={timezone}
                        onChange={setTimezone}
                        isRequired
                      />
                    </VStack>
                  </HStack>
                </Grid>
                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <Selector
                    label="Default Interface Language"
                    value={uiLang}
                    onChange={(v) => setUiLang((v as 'en' | 'ur') || 'en')}
                    options={[
                      { value: 'en', label: 'English' },
                      { value: 'ur', label: 'Urdu-Friendly (Roman/EN)' },
                    ]}
                  />
                  <Selector
                    label="Customer WhatsApp Message Language"
                    value={msgLang}
                    onChange={(v) => setMsgLang((v as 'en' | 'ur') || 'en')}
                    options={[
                      { value: 'en', label: 'English Templates' },
                      { value: 'ur', label: 'Urdu-Friendly Templates' },
                    ]}
                  />
                </Grid>
                <HStack gap={4} wrap="wrap">
                  <Switch
                    label="Workshop also services motorcycles"
                    value={supportsMotorcycles}
                    onChange={setSupportsMotorcycles}
                  />
                  <Switch
                    label="Owner has verified address, phone & services"
                    value={profileVerified}
                    onChange={setProfileVerified}
                  />
                </HStack>
                <VStack gap={1}>
                  <Text type="label" size="sm" weight="medium">
                    Workshop Logo (Optional · PNG/JPEG/WebP up to 256 KB)
                  </Text>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoUpload} />
                  {logoDataUrl ? (
                    <HStack gap={2} vAlign="center">
                      <img
                        src={logoDataUrl}
                        alt="Workshop logo preview"
                        style={{ height: 48, width: 48, objectFit: 'contain', borderRadius: 4 }}
                      />
                      <Button
                        label="Remove Logo"
                        size="sm"
                        variant="ghost"
                        onClick={() => setLogoDataUrl(null)}
                      />
                    </HStack>
                  ) : null}
                </VStack>
                <HStack hAlign="end">
                  <Button label="Next: Owner Account" variant="primary" onClick={validateStepAndAdvance} />
                </HStack>
              </VStack>
            ) : null}

            {step === 2 ? (
              <VStack gap={4}>
                <Heading level={2}>Create Workshop Owner Account</Heading>
                <Text type="supporting" color="secondary">
                  This owner account has full administrative, backup, financial, and team permissions.
                </Text>
                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <TextInput
                    label="Owner Full Name"
                    value={ownerName}
                    onChange={setOwnerName}
                    isRequired
                  />
                  <TextInput
                    label="Owner Phone"
                    type="tel"
                    isOptional
                    value={ownerPhone}
                    onChange={setOwnerPhone}
                  />
                </Grid>
                <TextInput
                  label="Owner Sign-In Email"
                  type="email"
                  value={ownerEmail}
                  onChange={setOwnerEmail}
                  isRequired
                />
                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <TextInput
                    label="Password (10+ chars)"
                    type="password"
                    value={ownerPassword}
                    onChange={setOwnerPassword}
                    isRequired
                  />
                  <TextInput
                    label="Confirm Password"
                    type="password"
                    value={ownerConfirm}
                    onChange={setOwnerConfirm}
                    isRequired
                  />
                </Grid>
                <Banner
                  status={pwdStrong ? 'success' : 'info'}
                  title="Password Policy"
                  description="Require at least 10 characters including uppercase, lowercase, a digit, and a symbol (e.g. Workshop#2026!)."
                />
                <HStack hAlign="between">
                  <Button label="Back" variant="secondary" onClick={() => setStep(1)} />
                  <Button label="Next: Hours & Billing" variant="primary" onClick={validateStepAndAdvance} />
                </HStack>
              </VStack>
            ) : null}

            {step === 3 ? (
              <VStack gap={4}>
                <Heading level={2}>Operating Hours, Holidays, Tax &amp; Numbering</Heading>
                <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
                  <TextInput
                    label="Opening Time (HH:MM)"
                    value={openTime}
                    onChange={setOpenTime}
                    placeholder="09:00"
                  />
                  <TextInput
                    label="Closing Time (HH:MM)"
                    value={closeTime}
                    onChange={setCloseTime}
                    placeholder="19:00"
                  />
                  <TextInput
                    label="Slot Length (Min)"
                    inputMode="numeric"
                    value={slotMinutes}
                    onChange={setSlotMinutes}
                  />
                  <TextInput
                    label="Max Concurrent Bays"
                    inputMode="numeric"
                    value={maxConcurrent}
                    onChange={setMaxConcurrent}
                  />
                </Grid>
                <VStack gap={1.5}>
                  <Text type="label" size="sm" weight="medium">
                    Weekly Holidays (Public booking will block closed days)
                  </Text>
                  <HStack gap={3} wrap="wrap">
                    {WEEKDAYS.map((day) => (
                      <Switch
                        key={day}
                        label={day.charAt(0).toUpperCase() + day.slice(1)}
                        value={weeklyHolidays.includes(day)}
                        onChange={(checked) => toggleHoliday(day, checked)}
                      />
                    ))}
                  </HStack>
                </VStack>
                <Divider />
                <Grid columns={{ minWidth: 160, max: 3 }} gap={3}>
                  <TextInput label="Tax Label" value={taxLabel} onChange={setTaxLabel} />
                  <TextInput
                    label="Tax Rate (%)"
                    inputMode="decimal"
                    value={taxPercent}
                    onChange={setTaxPercent}
                  />
                  <TextInput
                    label="Invoice Due Days"
                    inputMode="numeric"
                    value={dueDays}
                    onChange={setDueDays}
                  />
                </Grid>
                <Grid columns={{ minWidth: 160, max: 3 }} gap={3}>
                  <TextInput label="Job Prefix" value={jobPrefix} onChange={setJobPrefix} />
                  <TextInput label="Invoice Prefix" value={invoicePrefix} onChange={setInvoicePrefix} />
                  <TextInput label="Estimate Prefix" value={estimatePrefix} onChange={setEstimatePrefix} />
                </Grid>
                <Grid columns={{ minWidth: 160, max: 3 }} gap={3}>
                  <TextInput label="Starting Job #" inputMode="numeric" value={jobNext} onChange={setJobNext} />
                  <TextInput label="Starting Invoice #" inputMode="numeric" value={invoiceNext} onChange={setInvoiceNext} />
                  <TextInput label="Starting Estimate #" inputMode="numeric" value={estimateNext} onChange={setEstimateNext} />
                </Grid>
                <HStack hAlign="between">
                  <Button label="Back" variant="secondary" onClick={() => setStep(2)} />
                  <Button label="Next: Team & Catalog" variant="primary" onClick={validateStepAndAdvance} />
                </HStack>
              </VStack>
            ) : null}

            {step === 4 ? (
              <VStack gap={4}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                  <Heading level={2}>Staff Accounts &amp; Starter Catalog</Heading>
                  <Button
                    label="Add Staff Member"
                    size="sm"
                    variant="secondary"
                    icon={<Plus size={14} />}
                    onClick={addStaffRow}
                  />
                </HStack>

                {staffList.length === 0 ? (
                  <Text type="supporting" color="secondary">
                    You can add Service Advisors, Mechanics, and Cashiers now or anytime later in the Team section.
                  </Text>
                ) : (
                  <VStack gap={3}>
                    {staffList.map((s) => (
                      <Card key={s.id} padding={3}>
                        <VStack gap={2}>
                          <HStack hAlign="between" vAlign="center">
                            <Text weight="semibold" size="sm">
                              Staff Account
                            </Text>
                            <Button
                              label="Remove"
                              size="sm"
                              variant="ghost"
                              icon={<Trash2 size={14} />}
                              onClick={() =>
                                setStaffList((prev) => prev.filter((item) => item.id !== s.id))
                              }
                            />
                          </HStack>
                          <Grid columns={{ minWidth: 180, max: 2 }} gap={2}>
                            <TextInput
                              label="Name"
                              value={s.name}
                              onChange={(v) => updateStaffRow(s.id, { name: v })}
                              isRequired
                            />
                            <TextInput
                              label="Email"
                              type="email"
                              value={s.email}
                              onChange={(v) => updateStaffRow(s.id, { email: v })}
                              isRequired
                            />
                            <Selector
                              label="Role"
                              value={s.role}
                              onChange={(v) =>
                                updateStaffRow(s.id, {
                                  role: (v as DraftStaff['role']) || 'mechanic',
                                })
                              }
                              options={[
                                { value: 'service_advisor', label: 'Service Advisor' },
                                { value: 'mechanic', label: 'Mechanic / Technician' },
                                { value: 'cashier', label: 'Cashier' },
                              ]}
                            />
                            <TextInput
                              label="Strong Password"
                              type="password"
                              value={s.password}
                              onChange={(v) => updateStaffRow(s.id, { password: v })}
                              isRequired
                            />
                          </Grid>
                        </VStack>
                      </Card>
                    ))}
                  </VStack>
                )}

                <Divider />

                <Grid columns={{ minWidth: 260, max: 2 }} gap={4}>
                  <VStack gap={2}>
                    <Heading level={3}>Starter Service Categories</Heading>
                    <List density="compact">
                      {SERVICE_CATEGORIES.map((cat) => (
                        <ListItem
                          key={cat}
                          label={cat}
                          endContent={
                            <Switch
                              label={cat}
                              isLabelHidden
                              value={serviceCats.includes(cat)}
                              onChange={(checked: boolean) =>
                                toggleItem(serviceCats, setServiceCats, cat, checked)
                              }
                            />
                          }
                        />
                      ))}
                    </List>
                  </VStack>

                  <VStack gap={2}>
                    <Heading level={3}>Starter Spare Parts Categories</Heading>
                    <List density="compact">
                      {INVENTORY_CATEGORIES.map((cat) => (
                        <ListItem
                          key={cat}
                          label={cat}
                          endContent={
                            <Switch
                              label={cat}
                              isLabelHidden
                              value={inventoryCats.includes(cat)}
                              onChange={(checked: boolean) =>
                                toggleItem(inventoryCats, setInventoryCats, cat, checked)
                              }
                            />
                          }
                        />
                      ))}
                    </List>
                  </VStack>
                </Grid>

                <HStack hAlign="between" wrap="wrap" gap={2}>
                  <Button label="Back" variant="secondary" onClick={() => setStep(3)} />
                  <Button
                    type="submit"
                    variant="primary"
                    label={submitting ? 'Initializing Workshop...' : 'Launch Workshop System'}
                    icon={<CheckCircle2 size={16} />}
                    isLoading={submitting}
                  />
                </HStack>
              </VStack>
            ) : null}
          </form>
        </Section>
      </VStack>
    </VStack>
  );
}
