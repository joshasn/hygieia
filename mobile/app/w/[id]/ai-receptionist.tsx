import { Headset } from "lucide-react-native";
import { EmptyState, Page, PageTitle } from "../../../src/components/biz";

export default function Screen() {
  return (
    <Page>
      <PageTitle title="AI Receptionist" subtitle="Answer customer questions and handle bookings automatically" />
      <EmptyState icon={Headset} title="Coming soon" body="This feature is not available yet. We'll let you know when it launches." />
    </Page>
  );
}
