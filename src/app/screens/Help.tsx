import { useAuth } from '../session-store';

/** A plain-language guide for first-time GMs and players. */
export function Help() {
  const auth = useAuth();
  return (
    <div className="screen screen--library">
      <div className="library prose">
        <h1 className="glow">How to play</h1>
        <p>
          The GM builds a computer network out of <strong>nodes</strong> (folders, files, doors, cameras, traps). The players' hackers break into it one node at a
          time with Intelligence (Computers) checks. Failed checks add up and set off <strong>countermeasures</strong>: alarms, traces, feedback and attack
          programs.
        </p>

        <h2>Try it in two minutes (GM)</h2>
        <ol>
          <li>
            On the <a href="#/">Networks</a> page, press <strong>Demo network</strong>. The editor opens with a ready-made network.
          </li>
          <li>
            Press <strong>Run ▶</strong>. This is the GM screen: you see everything, including traps players can't see (dimmed, with a crossed eye).
          </li>
          <li>
            Open <strong>Hackers</strong> on the right and set your player's Int modifier and proficiency bonus.
          </li>
          <li>
            Click <strong>Lobby Kiosk</strong> and press <strong>Roll 1d20</strong>. Success opens it and shows what's inside; failure counts towards the
            failure limit.
          </li>
          <li>
            Press <strong>Player window</strong> to open the players' view, which shows only what they've found. Put it on a second screen or a TV.
          </li>
        </ol>

        <h2>Playing online</h2>
        {auth.server ? (
          <>
            <p>Everyone uses their own device. The GM hosts; players join with a room code.</p>
            <h3>GM</h3>
            <ol>
              <li>
                <strong>Sign in</strong> (top right). On a new server, the first account made becomes the admin.
              </li>
              <li>
                Make an <strong>invite link</strong> for each player (on your account page, or in the room panel) and send it to them. Each link makes one
                account.
              </li>
              <li>
                Open a network's Run screen and press <strong>Play online</strong>. You get a six-character room code.
              </li>
              <li>
                When players join, pick their hacker in the <strong>Room</strong> panel. Until then they only watch.
              </li>
              <li>
                Optional: tick <strong>Secret rolls</strong> so the server rolls for players and they see only ACCESS GRANTED or DENIED.
              </li>
            </ol>
            <h3>Players</h3>
            <ol>
              <li>Open the invite link from your GM and choose a username and password.</li>
              <li>
                Choose <a href="#/join">Join</a> and type the room code (or open the room link the GM sends).
              </li>
              <li>Once the GM gives you a hacker, click a node with an amber icon and roll.</li>
            </ol>
          </>
        ) : (
          <p>
            Online play needs this app's server (see the README on GitHub for Docker setup). This copy is running without one, so only table mode works: one
            device, with an optional Player window.
          </p>
        )}

        <h2>Building a network</h2>
        <ul>
          <li>
            <strong>New network</strong> starts with an Entry node. Select a node, then use the toolbar to add a child to it.
          </li>
          <li>Drag nodes to move them. Drag from a node's bottom dot to another node's top dot to change its parent.</li>
          <li>Each node's tier sets its DC. Click a node to edit its name, tier, password, contents and whether players can see it at the start.</li>
          <li>
            Countermeasures (Alarm, Trace, Feedback and so on) guard nodes: choose what they guard and what sets them off. Leave "guards" empty to guard the
            parent and its other children.
          </li>
          <li>Your work saves by itself. Use Export now and then to keep a backup file.</li>
        </ul>

        <h2>Words you'll see</h2>
        <dl>
          <dt>DC</dt>
          <dd>The number a check must meet or beat. It comes from the node's tier.</dd>
          <dt>Failures</dt>
          <dd>Failed checks. Reaching the limit (3 by default) sets off countermeasures that wait for it.</dd>
          <dt>Root</dt>
          <dd>Full control: modules and countermeasures open without checks. Hack the Root node, or beat a node's DC by a wide margin.</dd>
          <dt>Security Daemon</dt>
          <dd>While active, every other DC is +2. Hacking it removes the bonus and gives member rank.</dd>
          <dt>CP</dt>
          <dd>Persona points: the hacker's health in the network. Threats damage CP; at 0 the hacker crashes out.</dd>
          <dt>Round</dt>
          <dd>The GM presses Next round to run countdowns such as Trace and Purge Protocol.</dd>
        </dl>

        <h2>If something goes wrong</h2>
        <ul>
          <li>
            <strong>Made a mistake as GM?</strong> Undo steps back. Reset starts the session over without changing the network.
          </li>
          <li>
            <strong>Lost a network?</strong> In the editor, Versions keeps the last 10 saved versions.
          </li>
          <li>
            <strong>"No room with that code"?</strong> Check the code with your GM; they may have closed the room.
          </li>
          <li>
            <strong>Forgot your password?</strong> Ask the admin for a password reset link.
          </li>
          <li>
            <strong>Networks live in this browser</strong> unless you're signed in to a server. Clearing site data deletes them, so export a backup.
          </li>
        </ul>
      </div>
    </div>
  );
}
