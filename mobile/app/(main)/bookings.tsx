import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { Screen } from '../../components/Screen';
import { Timeline, type TimelineBlock } from '../../components/Timeline';
import { Banner, Button, Chip, DateField, PageTitle, CLASS_TONE, THERAPY_FALLBACK, confirmAction, font, classTone } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { addDays, addMinutes, formatLong, latinRun, todayISO } from '../../lib/format';
import { plural, useI18n } from '../../lib/i18n';
import type { Doctor, GymClass } from '../../lib/types';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLASS_NAMES = ['Yoga', 'Aerobics', 'Zumba'] as const;
const STARTS = ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '16:00', '17:00', '18:00'];
const LENGTHS = [45, 60, 90];

function blockOf(item: GymClass): TimelineBlock {
  return {
    id: item.id,
    startTime: item.startTime,
    endTime: item.endTime,
    title: item.name,
    detail: item.trainerName,
    tone: item.name,
  };
}

export default function ClassesScreen() {
  const { user } = useAuth();
  const { t, back, forward, nameAlign } = useI18n();
  const today = todayISO();
  const [date, setDate] = useState(today);
  const [classes, setClasses] = useState<GymClass[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [trainers, setTrainers] = useState<Doctor[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState<(typeof CLASS_NAMES)[number]>('Yoga');
  const [start, setStart] = useState('09:00');
  const [length, setLength] = useState(60);
  const [trainerId, setTrainerId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const scroller = useRef<ScrollView>(null);
  const detailTop = useRef(0);
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  const isToday = date === today;
  const mine = trainers.some((trainer) => trainer.id === user?.id);
  const canSave = user ? user.role !== 'user' || mine : false;
  const selected = classes.find((item) => item.id === selectedId) ?? null;
  const canRemove = Boolean(user && selected && (user.role !== 'user' || selected.trainerId === user.id));

  useEffect(() => {
    api.doctors().then((data) => setTrainers(data.doctors)).catch(() => setError('Could not load the trainers.'));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const data = await api.classes(date);
      setClasses(data.classes);
      setSelectedId((current) => (data.classes.some((item) => item.id === current) ? current : null));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load classes.');
    } finally {
      setLoading(false);
    }
  }, [date]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  function goTo(next: string) {
    if (!DATE.test(next) || next === date) return;
    setDate(next);
    setSelectedId(null);
    setClasses([]);
    setAdding(false);
  }

  function select(block: TimelineBlock) {
    setSelectedId(block.id);
    requestAnimationFrame(() => {
      scroller.current?.scrollTo({ y: Math.max(detailTop.current - 16, 0), animated: true });
    });
  }

  async function save() {
    const end = addMinutes(start, length);
    if (!end) {
      setError('That class runs past midnight.');
      return;
    }
    const chosenTrainer = user?.role === 'user' ? user.id : trainerId;
    if (!chosenTrainer) {
      setError('Choose a trainer.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.createClass({
        name,
        scheduledDate: date,
        startTime: start,
        endTime: end,
        trainerId: chosenTrainer,
      });
      setClasses((current) => [...current, result.class].sort((left, right) => left.startTime.localeCompare(right.startTime)));
      setSelectedId(result.class.id);
      setAdding(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the class.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: GymClass) {
    const ok = await confirmAction('Remove this class?', `${item.name} · ${item.trainerName}`);
    if (!ok) return;
    setError(null);
    try {
      await api.deleteClass(item.id);
      setClasses((current) => current.filter((row) => row.id !== item.id));
      setSelectedId(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove the class.');
    }
  }

  const tone = classTone(selected?.name);

  return (
    <Screen ref={scroller}>
      <PageTitle
        kicker="Classes"
        title={formatLong(date)}
        detail={loading ? t('Opening the day…') : plural(classes.length, '1 class', '{n} classes')}
      />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <View className="mb-4 flex-row flex-wrap">
        <Chip label="Yesterday" active={date === yesterday} onPress={() => goTo(yesterday)} />
        <Chip label="Today" active={isToday} onPress={() => goTo(today)} />
        <Chip label="Tomorrow" active={date === tomorrow} onPress={() => goTo(tomorrow)} />
      </View>
      <View className="mb-5 flex-row items-end">
        <View className="me-3 flex-1">
          <DateField label="Choose a day" value={date} onChange={goTo} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Previous day')}
          onPress={() => goTo(addDays(date, -1))}
          className="mb-4 me-2 h-12 w-12 items-center justify-center rounded-xl border border-line bg-card"
        >
          <Text style={font.semibold} className="text-base text-ink">
            {back}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Next day')}
          onPress={() => goTo(addDays(date, 1))}
          className="mb-4 h-12 w-12 items-center justify-center rounded-xl border border-line bg-card"
        >
          <Text style={font.semibold} className="text-base text-ink">
            {forward}
          </Text>
        </Pressable>
      </View>
      {canSave ? (
        <Pressable accessibilityRole="button" onPress={() => setAdding((open) => !open)} className="mb-5 self-start rounded-full bg-clay px-3 py-2">
          <Text style={font.medium} className="text-sm text-card">
            {adding ? t('Close') : t('Add a class')}
          </Text>
        </Pressable>
      ) : null}
      {adding ? (
        <View className="mb-5 rounded-2xl border border-line bg-card p-4">
          <Text style={font.medium} className="mb-2 text-xs uppercase tracking-widest text-moss">
            {t('Class')}
          </Text>
          <View className="flex-row flex-wrap">
            {CLASS_NAMES.map((item) => (
              <Chip key={item} label={item} active={name === item} onPress={() => setName(item)} />
            ))}
          </View>
          {user && user.role !== 'user' ? (
            <>
              <Text style={font.medium} className="mb-2 mt-2 text-xs uppercase tracking-widest text-moss">
                {t('Trainer')}
              </Text>
              <View className="flex-row flex-wrap">
                {trainers.map((trainer) => (
                  <Chip key={trainer.id} label={trainer.name} raw active={trainerId === trainer.id} onPress={() => setTrainerId(trainer.id)} />
                ))}
              </View>
            </>
          ) : null}
          <Text style={font.medium} className="mb-2 mt-2 text-xs uppercase tracking-widest text-moss">
            {t('Start')}
          </Text>
          <View className="flex-row flex-wrap">
            {STARTS.map((time) => (
              <Chip key={time} label={time} active={start === time} onPress={() => setStart(time)} />
            ))}
          </View>
          <Text style={font.medium} className="mb-2 mt-2 text-xs uppercase tracking-widest text-moss">
            {t('Length')}
          </Text>
          <View className="flex-row flex-wrap">
            {LENGTHS.map((minutes) => (
              <Chip key={minutes} label={`${minutes} min`} active={length === minutes} onPress={() => setLength(minutes)} />
            ))}
          </View>
          <Button label={busy ? 'Saving…' : 'Save class'} disabled={busy} onPress={() => void save()} />
        </View>
      ) : null}
      <Timeline key={date} blocks={classes.map(blockOf)} selectedId={selectedId} isToday={isToday} onSelect={select} />
      {classes.length === 0 && !loading ? (
        <Text style={font.sans} className="mt-3 text-base text-mute">
          {t('No classes on this day.')}
        </Text>
      ) : null}
      <View className="mt-4 flex-row flex-wrap">
        {Object.values(CLASS_TONE).map((item) => (
          <Legend key={item.label} swatch={item.bg} mark={item.line} label={item.label} />
        ))}
        <Legend swatch={THERAPY_FALLBACK.bg} mark={THERAPY_FALLBACK.line} label={THERAPY_FALLBACK.label} />
      </View>
      <View className="mt-6" onLayout={(event) => { detailTop.current = event.nativeEvent.layout.y; }}>
        {selected ? (
          <View className="rounded-2xl border border-line bg-card p-4" style={{ borderStartWidth: 4, borderStartColor: tone.line }}>
            <Text style={font.medium} className="text-xs uppercase tracking-widest text-moss">
              {t('Class')}
            </Text>
            <Text style={font.display} className="mt-1 text-3xl text-ink">
              {t(selected.name)}
            </Text>
            <Text style={[font.sans, nameAlign]} className="mt-2 text-base text-ink">
              {selected.trainerName}
            </Text>
            <Text style={font.sans} className="mt-1 text-base text-mute">
              {latinRun(`${selected.startTime}–${selected.endTime}`)}
            </Text>
            {canRemove ? (
              <Pressable accessibilityRole="button" onPress={() => void remove(selected)} className="mt-4 self-start">
                <Text style={font.medium} className="text-sm text-moss">
                  {t('Remove')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <Text style={font.sans} className="text-base leading-6 text-mute">
            {t('Select a class on the timeline to see the trainer and the time.')}
          </Text>
        )}
      </View>
    </Screen>
  );
}

function Legend({ swatch, mark, label }: { swatch: string; mark: string; label: string }) {
  const { t } = useI18n();
  return (
    <View className="mb-2 me-4 flex-row items-center">
      <View style={{ backgroundColor: swatch, borderColor: mark, borderWidth: 2 }} className="me-2 h-3.5 w-3.5 rounded-full" />
      <Text style={font.sans} className="text-sm text-mute">
        {t(label)}
      </Text>
    </View>
  );
}
