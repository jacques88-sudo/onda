import { Settings, UserRound } from "lucide-react";

import { useSetting } from "@/hooks/use-settings";
import { useAccount } from "@/lib/account";
import { normalizeProfile, PROFILE } from "@/lib/profile";
import { cn } from "@/lib/utils";

/** The picture of who is in the account; empty for the others. */
export function useProfilePhoto(): [string, (photo: string) => Promise<void>] {
  const { status } = useAccount();
  const [raw, save] = useSetting(PROFILE);
  return [status === "in" ? normalizeProfile(raw).photo : "", (photo) => save({ photo })];
}

export function ProfilePhoto({ className }: { className?: string }) {
  const [photo] = useProfilePhoto();
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted",
        className,
      )}
    >
      {photo ? (
        <img src={photo} alt="" className="size-full object-cover" />
      ) : (
        <UserRound aria-hidden className="size-1/2 text-muted-foreground" />
      )}
    </span>
  );
}

/** What leads to the settings: the listener's picture, once there is one. */
export function SettingsIcon({ photoClass }: { photoClass: string }) {
  const [photo] = useProfilePhoto();
  return photo ? <ProfilePhoto className={photoClass} /> : <Settings className="size-5" />;
}
