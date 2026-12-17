import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Screen } from '../../../components/Screen';
import { Banner, Button, Chip, DateField, Field, PageTitle, font } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { GENDERS, PATIENT_TYPES, PAYER_TYPES, hasSessionQuota, todayISO } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import type { Doctor } from '../../../lib/types';

export default function NewPatientScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useI18n();
  const ownType = user?.therapyType ?? null;
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<(typeof GENDERS)[number] | null>(null);
  const [patientType, setPatientType] = useState<(typeof PAYER_TYPES)[number]>('Monthly');
  const [sessionsAllotted, setSessionsAllotted] = useState('');
  const [therapy, setTherapy] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState<number | null>(null);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.doctors().then((data) => {
      setDoctors(data.doctors);
      if (ownType) {
        setTherapy(ownType);
        setDoctorId(user?.id ?? null);
      }
    }).catch(() => setError('Could not load the trainers.'));
  }, [ownType, user?.id]);

  function chooseTherapy(item: string) {
    setTherapy(item);
    setDoctorId((current) => (doctors.some((doctor) => doctor.id === current && doctor.therapyType === item) ? current : null));
  }

  async function submit() {
    if (name.trim().length < 2) {
      setError('Enter the member name.');
      return;
    }
    if (phone.trim().length < 3) {
      setError('Enter a phone number.');
      return;
    }
    if (!gender) {
      setError('Choose male or female.');
      return;
    }
    if (!therapy || !doctorId) {
      setError('Choose a type and one of its trainers.');
      return;
    }
    const covered = hasSessionQuota(patientType);
    const allotted = covered ? Number(sessionsAllotted.trim()) : null;
    if (covered && (!Number.isInteger(allotted) || (allotted ?? 0) < 0 || sessionsAllotted.trim() === '')) {
      setError('Enter how many sessions this membership includes.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.createPatient({
        fullName: name.trim(),
        phone: phone.trim(),
        dateOfBirth: dob || null,
        gender,
        patientType,
        sessionsAllotted: allotted,
        therapyType: therapy,
        doctorId,
        notes: notes.trim() || null,
      });
      router.replace({ pathname: '/patients/[id]', params: { id: String(result.patient.id) } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add the member.');
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Pressable accessibilityRole="button" onPress={() => router.back()} className="mb-4 self-start">
        <Text style={font.medium} className="text-sm text-moss">
          {t('Back to members')}
        </Text>
      </Pressable>
      <PageTitle kicker="Members" title="Add a member" detail="Name, phone, birthday, gender, membership, type, one trainer, and training notes." />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Field label="Name" value={name} onChangeText={setName} placeholder="Member name" autoCapitalize="words" />
      <Field label="Phone number" value={phone} onChangeText={setPhone} placeholder="555-0100" keyboardType="phone-pad" />
      <DateField label="Date of birth" value={dob} onChange={setDob} max={todayISO()} />
      <Text style={font.medium} className="mb-2 text-xs uppercase tracking-widest text-moss">
        {t('Gender')}
      </Text>
      <View className="mb-4 flex-row flex-wrap">
        {GENDERS.map((item) => (
          <Chip key={item} label={item} active={gender === item} onPress={() => setGender(item)} />
        ))}
      </View>
      <Text style={font.medium} className="mb-2 text-xs uppercase tracking-widest text-moss">
        {t('Membership')}
      </Text>
      <View className="mb-4 flex-row flex-wrap">
        {PAYER_TYPES.map((item) => (
          <Chip
            key={item}
            label={item}
            active={patientType === item}
            onPress={() => {
              setPatientType(item);
              if (!hasSessionQuota(item)) setSessionsAllotted('');
            }}
          />
        ))}
      </View>
      {hasSessionQuota(patientType) ? (
        <Field
          label="Number of sessions"
          value={sessionsAllotted}
          onChangeText={setSessionsAllotted}
          keyboardType="number-pad"
          placeholder="12"
        />
      ) : null}
      <Text style={font.medium} className="mb-2 text-xs uppercase tracking-widest text-moss">
        {t('Type')}
      </Text>
      <View className="mb-4 flex-row flex-wrap">
        {(ownType ? [ownType] : PATIENT_TYPES).map((item) => (
          <Chip key={item} label={item} active={therapy === item} onPress={() => chooseTherapy(item)} />
        ))}
      </View>
      <Text style={font.medium} className="mb-2 text-xs uppercase tracking-widest text-moss">
        {t('Trainer')}
      </Text>
      <View className="mb-4 flex-row flex-wrap">
        {doctors
          .filter((doctor) => doctor.therapyType === therapy && (!ownType || doctor.id === user?.id))
          .map((doctor) => (
            <Chip key={doctor.id} label={doctor.name} raw active={doctorId === doctor.id} onPress={() => setDoctorId(doctor.id)} />
          ))}
      </View>
      <View className="mt-4">
        <Field
          label="Training notes"
          value={notes}
          onChangeText={setNotes}
          multiline
          placeholder="Goals, limits, and anything the floor should know"
        />
      </View>
      <Button label={busy ? 'Saving…' : 'Save member'} disabled={busy} onPress={() => void submit()} />
    </Screen>
  );
}
