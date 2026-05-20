import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';

// Show notifications when app is in foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const STORAGE_KEY = 'dad_reminders_v1';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// expo-notifications weekday: 1=Sunday … 7=Saturday
const DAY_TO_WEEKDAY = [1, 2, 3, 4, 5, 6, 7];

const COLORS = {
  primary: '#2563EB',
  danger: '#DC2626',
  success: '#16A34A',
  bg: '#F8FAFC',
  card: '#FFFFFF',
  border: '#E2E8F0',
  text: '#1E293B',
  muted: '#64748B',
  dayActive: '#2563EB',
  dayInactive: '#E2E8F0',
};

async function requestPermissions() {
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

async function scheduleReminder(reminder) {
  const ids = [];
  const { hour, minute, days, title, body } = reminder;
  const content = { title, body: body || 'Time for your reminder!', sound: true };

  if (days.length === 0) {
    // Daily
    const id = await Notifications.scheduleNotificationAsync({
      content,
      trigger: { type: SchedulableTriggerInputTypes.DAILY, hour, minute },
    });
    ids.push(id);
  } else {
    // Weekly on selected days
    for (const dayIndex of days) {
      const id = await Notifications.scheduleNotificationAsync({
        content,
        trigger: {
          type: SchedulableTriggerInputTypes.WEEKLY,
          weekday: DAY_TO_WEEKDAY[dayIndex],
          hour,
          minute,
        },
      });
      ids.push(id);
    }
  }
  return ids;
}

async function cancelReminder(notifIds) {
  for (const id of notifIds) {
    await Notifications.cancelScheduledNotificationAsync(id);
  }
}

export default function App() {
  const [reminders, setReminders] = useState([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [permGranted, setPermGranted] = useState(false);

  // Form state
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [hour, setHour] = useState('8');
  const [minute, setMinute] = useState('00');
  const [selectedDays, setSelectedDays] = useState([]); // empty = every day
  const [editId, setEditId] = useState(null);

  const notifListener = useRef();

  useEffect(() => {
    (async () => {
      const granted = await requestPermissions();
      setPermGranted(granted);
      await loadReminders();

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Reminders',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default',
        });
      }
    })();

    notifListener.current = Notifications.addNotificationReceivedListener(() => {});
    return () => {
      Notifications.removeNotificationSubscription(notifListener.current);
    };
  }, []);

  async function loadReminders() {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) setReminders(JSON.parse(raw));
    } catch (_) {}
  }

  async function saveReminders(updated) {
    setReminders(updated);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }

  function openAdd() {
    setTitle('');
    setBody('');
    setHour('8');
    setMinute('00');
    setSelectedDays([]);
    setEditId(null);
    setModalVisible(true);
  }

  function openEdit(reminder) {
    setTitle(reminder.title);
    setBody(reminder.body || '');
    setHour(String(reminder.hour));
    setMinute(String(reminder.minute).padStart(2, '0'));
    setSelectedDays([...reminder.days]);
    setEditId(reminder.id);
    setModalVisible(true);
  }

  async function handleSave() {
    if (!title.trim()) {
      Alert.alert('Missing title', 'Please enter a reminder name.');
      return;
    }
    const h = parseInt(hour, 10);
    const m = parseInt(minute, 10);
    if (isNaN(h) || h < 0 || h > 23 || isNaN(m) || m < 0 || m > 59) {
      Alert.alert('Invalid time', 'Enter a valid hour (0-23) and minute (0-59).');
      return;
    }
    if (!permGranted) {
      Alert.alert('No permission', 'Notification permission was not granted. Please enable it in Settings.');
      return;
    }

    if (editId) {
      // Cancel old notifications
      const existing = reminders.find((r) => r.id === editId);
      if (existing) await cancelReminder(existing.notifIds);
    }

    const reminder = {
      id: editId || String(Date.now()),
      title: title.trim(),
      body: body.trim(),
      hour: h,
      minute: m,
      days: selectedDays,
      enabled: true,
      notifIds: [],
    };

    try {
      reminder.notifIds = await scheduleReminder(reminder);
    } catch (e) {
      Alert.alert('Error', 'Could not schedule notification: ' + e.message);
      return;
    }

    let updated;
    if (editId) {
      updated = reminders.map((r) => (r.id === editId ? reminder : r));
    } else {
      updated = [...reminders, reminder];
    }

    await saveReminders(updated);
    setModalVisible(false);
  }

  async function handleDelete(reminder) {
    Alert.alert('Delete reminder', `Delete "${reminder.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await cancelReminder(reminder.notifIds);
          await saveReminders(reminders.filter((r) => r.id !== reminder.id));
        },
      },
    ]);
  }

  async function handleToggle(reminder) {
    if (reminder.enabled) {
      await cancelReminder(reminder.notifIds);
      const updated = reminders.map((r) =>
        r.id === reminder.id ? { ...r, enabled: false, notifIds: [] } : r,
      );
      await saveReminders(updated);
    } else {
      if (!permGranted) {
        Alert.alert('No permission', 'Enable notification permission in Settings.');
        return;
      }
      try {
        const notifIds = await scheduleReminder(reminder);
        const updated = reminders.map((r) =>
          r.id === reminder.id ? { ...r, enabled: true, notifIds } : r,
        );
        await saveReminders(updated);
      } catch (e) {
        Alert.alert('Error', e.message);
      }
    }
  }

  function toggleDay(index) {
    setSelectedDays((prev) =>
      prev.includes(index) ? prev.filter((d) => d !== index) : [...prev, index],
    );
  }

  function formatTime(h, m) {
    const period = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return `${displayH}:${String(m).padStart(2, '0')} ${period}`;
  }

  function formatDays(days) {
    if (days.length === 0) return 'Every day';
    if (days.length === 7) return 'Every day';
    if (JSON.stringify([...days].sort()) === JSON.stringify([1, 2, 3, 4, 5])) return 'Weekdays';
    if (JSON.stringify([...days].sort()) === JSON.stringify([0, 6])) return 'Weekends';
    return days.map((d) => DAYS[d]).join(', ');
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Reminders</Text>
        {!permGranted && (
          <Text style={styles.permWarning}>Notifications off — check Settings</Text>
        )}
      </View>

      {/* Reminder list */}
      {reminders.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>No reminders yet.</Text>
          <Text style={styles.emptyHint}>Tap + Add Reminder to get started.</Text>
        </View>
      ) : (
        <FlatList
          data={reminders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <View style={[styles.card, !item.enabled && styles.cardDisabled]}>
              <View style={styles.cardLeft}>
                <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
                <Text style={styles.cardTime}>{formatTime(item.hour, item.minute)}</Text>
                <Text style={styles.cardDays}>{formatDays(item.days)}</Text>
              </View>
              <View style={styles.cardRight}>
                <Switch
                  value={item.enabled}
                  onValueChange={() => handleToggle(item)}
                  trackColor={{ false: COLORS.border, true: COLORS.primary }}
                  thumbColor="#fff"
                />
                <TouchableOpacity onPress={() => openEdit(item)} style={styles.editBtn}>
                  <Text style={styles.editBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleDelete(item)} style={styles.deleteBtn}>
                  <Text style={styles.deleteBtnText}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      )}

      {/* Add button */}
      <TouchableOpacity style={styles.addButton} onPress={openAdd}>
        <Text style={styles.addButtonText}>+ Add Reminder</Text>
      </TouchableOpacity>

      {/* Add/Edit modal */}
      <Modal visible={modalVisible} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modal}>
          <ScrollView contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.modalTitle}>{editId ? 'Edit Reminder' : 'New Reminder'}</Text>

            <Text style={styles.label}>Reminder Name</Text>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Take medication"
              placeholderTextColor={COLORS.muted}
              returnKeyType="next"
              maxLength={60}
            />

            <Text style={styles.label}>Note (optional)</Text>
            <TextInput
              style={styles.input}
              value={body}
              onChangeText={setBody}
              placeholder="e.g. With a glass of water"
              placeholderTextColor={COLORS.muted}
              maxLength={100}
            />

            <Text style={styles.label}>Time</Text>
            <View style={styles.timeRow}>
              <View style={styles.timeField}>
                <Text style={styles.timeFieldLabel}>Hour (0–23)</Text>
                <TextInput
                  style={styles.timeInput}
                  value={hour}
                  onChangeText={setHour}
                  keyboardType="number-pad"
                  maxLength={2}
                  placeholder="8"
                  placeholderTextColor={COLORS.muted}
                />
              </View>
              <Text style={styles.timeSep}>:</Text>
              <View style={styles.timeField}>
                <Text style={styles.timeFieldLabel}>Minute</Text>
                <TextInput
                  style={styles.timeInput}
                  value={minute}
                  onChangeText={setMinute}
                  keyboardType="number-pad"
                  maxLength={2}
                  placeholder="00"
                  placeholderTextColor={COLORS.muted}
                />
              </View>
            </View>

            <Text style={styles.label}>
              Repeat on{' '}
              <Text style={styles.labelHint}>(leave empty = every day)</Text>
            </Text>
            <View style={styles.daysRow}>
              {DAYS.map((day, i) => (
                <TouchableOpacity
                  key={day}
                  style={[
                    styles.dayChip,
                    selectedDays.includes(i) && styles.dayChipActive,
                  ]}
                  onPress={() => toggleDay(i)}
                >
                  <Text
                    style={[
                      styles.dayChipText,
                      selectedDays.includes(i) && styles.dayChipTextActive,
                    ]}
                  >
                    {day}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={styles.saveButton} onPress={handleSave}>
              <Text style={styles.saveButtonText}>Save Reminder</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelButton} onPress={() => setModalVisible(false)}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },

  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  headerTitle: { fontSize: 28, fontWeight: '700', color: COLORS.text },
  permWarning: { fontSize: 13, color: COLORS.danger, marginTop: 4 },

  list: { padding: 16, gap: 12 },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
  emptyText: { fontSize: 20, fontWeight: '600', color: COLORS.muted, marginBottom: 8 },
  emptyHint: { fontSize: 16, color: COLORS.muted, textAlign: 'center' },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardDisabled: { opacity: 0.5 },
  cardLeft: { flex: 1 },
  cardTitle: { fontSize: 18, fontWeight: '600', color: COLORS.text, marginBottom: 2 },
  cardTime: { fontSize: 22, fontWeight: '700', color: COLORS.primary, marginBottom: 2 },
  cardDays: { fontSize: 14, color: COLORS.muted },
  cardRight: { alignItems: 'center', gap: 8, marginLeft: 12 },
  editBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: COLORS.primary },
  editBtnText: { color: COLORS.primary, fontWeight: '600', fontSize: 14 },
  deleteBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: COLORS.danger },
  deleteBtnText: { color: COLORS.danger, fontWeight: '600', fontSize: 14 },

  addButton: {
    margin: 16,
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
  },
  addButtonText: { color: '#fff', fontSize: 18, fontWeight: '700' },

  modal: { flex: 1, backgroundColor: COLORS.bg },
  modalContent: { padding: 24, gap: 4 },
  modalTitle: { fontSize: 26, fontWeight: '700', color: COLORS.text, marginBottom: 16 },

  label: { fontSize: 16, fontWeight: '600', color: COLORS.text, marginTop: 12, marginBottom: 6 },
  labelHint: { fontWeight: '400', color: COLORS.muted, fontSize: 14 },

  input: {
    backgroundColor: COLORS.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 17,
    color: COLORS.text,
  },

  timeRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  timeField: { flex: 1 },
  timeFieldLabel: { fontSize: 13, color: COLORS.muted, marginBottom: 4 },
  timeInput: {
    backgroundColor: COLORS.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 24,
    fontWeight: '700',
    color: COLORS.text,
    textAlign: 'center',
  },
  timeSep: { fontSize: 28, fontWeight: '700', color: COLORS.text, marginBottom: 10 },

  daysRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  dayChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: COLORS.dayInactive,
  },
  dayChipActive: { backgroundColor: COLORS.dayActive },
  dayChipText: { fontSize: 15, fontWeight: '600', color: COLORS.muted },
  dayChipTextActive: { color: '#fff' },

  saveButton: {
    marginTop: 24,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 18,
    alignItems: 'center',
  },
  saveButtonText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  cancelButton: {
    marginTop: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelButtonText: { color: COLORS.muted, fontSize: 16 },
});
