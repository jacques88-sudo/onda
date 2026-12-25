import { Camera, Check, CloudOff, LogOut, RefreshCw, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { ProfilePhoto, useProfilePhoto } from "@/components/ProfilePhoto";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AccountError,
  choosePassword,
  forgotPassword,
  signIn,
  signOut,
  signUp,
  syncNow,
  useAccount,
  type AccountView,
} from "@/lib/account";
import { toProfilePhoto } from "@/lib/profile";

const MOST_SIMPLE = 8;

const PROBLEMS: Record<AccountView["problem"], string> = {
  "": "",
  offline: "Senza internet: si aggiorna appena torna.",
  expired: "Devi entrare di nuovo.",
  failed: "L'ultimo aggiornamento non è riuscito. Onda riprova da sola.",
};

const timeOf = (at: number) =>
  new Date(at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });

/** Does something with the account, and tells how it went when it goes wrong. */
function useWork(): [boolean, (work: () => Promise<void>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(
        error instanceof AccountError
          ? error.message
          : "Non riesco a collegarmi. Controlla internet e riprova.",
      );
    } finally {
      setBusy(false);
    }
  };
  return [busy, run];
}

function Enter({ expired }: { expired: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, run] = useWork();
  const address = email.trim().toLowerCase();

  const enter = (event: FormEvent) => {
    event.preventDefault();
    void run(() => signIn(address, password));
  };
  const create = () => {
    if (!address.includes("@")) return void toast.info("Scrivi prima la tua email.");
    if (password.length < MOST_SIMPLE)
      return void toast.info(`Scegli una password di almeno ${MOST_SIMPLE} caratteri.`);
    void run(() => signUp(address, password));
  };
  const forgot = () => {
    if (!address.includes("@")) return void toast.info("Scrivi prima la tua email.");
    void run(async () => {
      await forgotPassword(address);
      toast.success("Guarda la posta", {
        description: "Ti ho mandato un link per scegliere una nuova password.",
        duration: 10000,
      });
    });
  };

  return (
    <form onSubmit={enter} className="grid gap-4">
      {expired && <p className="text-[15px] font-semibold">{PROBLEMS.expired}</p>}
      <div className="grid gap-1.5">
        <Label htmlFor="account-email">Email</Label>
        <Input
          id="account-email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="h-11"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="account-password">Password</Label>
        <Input
          id="account-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="h-11"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-10 rounded-full" disabled={busy}>
          Entra
        </Button>
        <Button
          type="button"
          variant="secondary"
          className="h-10 rounded-full"
          disabled={busy}
          onClick={create}
        >
          Crea account
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-10 rounded-full"
          disabled={busy}
          onClick={forgot}
        >
          Password dimenticata
        </Button>
      </div>
      <p className="text-sm text-pretty text-muted-foreground">
        La prima volta, quello che c'è qui e quello che c'è nell'account si uniscono: non viene
        cancellato nulla.
      </p>
    </form>
  );
}

function NewPassword() {
  const [password, setPassword] = useState("");
  const [busy, run] = useWork();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => choosePassword(password));
      }}
      className="grid gap-4"
    >
      <div className="grid gap-1.5">
        <Label htmlFor="new-password">Nuova password</Label>
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MOST_SIMPLE}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="h-11"
        />
      </div>
      <Button type="submit" className="h-10 justify-self-start rounded-full" disabled={busy}>
        Salva la password
      </Button>
    </form>
  );
}

function Photo() {
  const [photo, save] = useProfilePhoto();
  const input = useRef<HTMLInputElement>(null);
  const choose = async (file: File) => {
    const small = await toProfilePhoto(file);
    if (small) await save(small);
    else toast.error("Non riesco a leggere questa immagine. Prova con una foto JPG o PNG.");
  };
  return (
    <div className="mb-5 flex items-center gap-4">
      <ProfilePhoto className="size-20" />
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="profile-photo"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void choose(file);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          className="h-10 rounded-full"
          onClick={() => input.current?.click()}
        >
          <Camera /> {photo ? "Cambia foto" : "Scegli una foto"}
        </Button>
        {photo && (
          <Button
            type="button"
            variant="ghost"
            className="h-10 rounded-full"
            onClick={() => void save("")}
          >
            <X /> Togli
          </Button>
        )}
      </div>
    </div>
  );
}

function Inside({ email, busy, last, problem }: AccountView) {
  const [leaving, run] = useWork();
  return (
    <>
      <Photo />
      <p className="font-semibold break-words">{email}</p>
      <p role="status" className="mt-1 mb-4 flex items-center gap-2 text-sm text-muted-foreground">
        {problem ? (
          <>
            <CloudOff aria-hidden className="size-4 shrink-0" /> {PROBLEMS[problem]}
          </>
        ) : last > 0 ? (
          <>
            <Check aria-hidden className="size-4 shrink-0 text-primary" /> Aggiornato alle{" "}
            {timeOf(last)}
          </>
        ) : (
          "Aggiorno…"
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className="h-10 rounded-full"
          disabled={busy}
          onClick={() => void syncNow()}
        >
          <RefreshCw /> Aggiorna adesso
        </Button>
        <Button
          type="button"
          variant="secondary"
          className="h-10 rounded-full"
          disabled={leaving}
          onClick={() => void run(signOut)}
        >
          <LogOut /> Esci
        </Button>
      </div>
      <p className="mt-4 text-sm text-pretty text-muted-foreground">
        Se esci, quello che c'è su questo dispositivo resta qui e smette solo di aggiornarsi.
      </p>
    </>
  );
}

/** Inside the card of the settings. */
export function AccountPanel() {
  const account = useAccount();
  if (account.status === "password") return <NewPassword />;
  return account.status === "in" ? (
    <Inside {...account} />
  ) : (
    <Enter expired={account.problem === "expired"} />
  );
}
