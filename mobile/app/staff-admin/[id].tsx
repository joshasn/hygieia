import { Redirect, useLocalSearchParams } from "expo-router";

/** Legacy route: team management now lives in the workspace's Staff page. */
export default function StaffAdminRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/w/${String(id)}/staff` as never} />;
}
