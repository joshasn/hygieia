import { Images } from "lucide-react-native";
import { EmptyState, Page, PageTitle } from "../../../src/components/biz";

export default function Screen() {
  return (
    <Page>
      <PageTitle title="Inspiration" subtitle="Share style inspiration with customers" />
      <EmptyState icon={Images} title="Coming soon" body="This feature is not available yet. We'll let you know when it launches." />
    </Page>
  );
}
