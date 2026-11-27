import { Stack, useLocalSearchParams } from "expo-router";
import { ScrollView } from "react-native";
import { DayCalendar } from "../../../src/components/DayCalendar";
import { Display, Eyebrow } from "../../../src/components/ui";

export default function BusinessCalendar() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Stack.Screen options={{ title: "Calendar" }} />
      <Eyebrow>Calendar</Eyebrow>
      <Display size={28}>Bookings</Display>
      <DayCalendar businessId={String(id)} canCancel canMark showMoney />
    </ScrollView>
  );
}
