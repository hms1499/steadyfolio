import { StartPage } from "../start/start-page";

// The wallet list, reached from the dashboard: unlike /start it never opens the current wallet by itself.
export default function Wallets() {
  return <StartPage pick />;
}
