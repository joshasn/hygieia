import { Megaphone } from "lucide-react-native";
import { EmptyState, Page, PageTitle } from "../../../src/components/biz";

export default function Screen() {
  return (
    <Page>
      <PageTitle title="AI Marketing" subtitle="Draft promotions and campaigns" />
      <EmptyState icon={Megaphone} title="Coming soon" body="This feature is not available yet. We'll let you know when it launches." />
    </Page>
  );
}
