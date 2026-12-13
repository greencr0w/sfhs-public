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
        <p>
          On the <a href="#/">Networks</a> page, press <strong>Start tutorial</strong>. A practice network opens on the GM screen with step-by-step
          instructions: pick a node, hack it, read a file, use a password, operate a door, and open the Player window.
        </p>
        <p>
          After that, try a template (Personal Datapad for a quick hack, Corporate Office, Starship Systems or Military Black Site), or the big demo
          network that uses every node type. Templates open in the editor so you can change anything, then press <strong>Run ▶</strong>.
        </p>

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
              <li>
                <strong>One check per round</strong> is on by default: each hacker makes one check, then waits for you to press <strong>Next round</strong>. Untick it
                for quick play outside combat.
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
          <li>
            Converging routes: hold Shift while you drag (or use Routes in on the node's panel) to give a node a second parent. Players reach it once any
            one route is open, so a hard firewall can be a short cut past a longer, easier path.
          </li>
          <li>
            More network logic on each node's panel: <strong>Needs these open first</strong> (a node that takes two keys); a route can be marked{' '}
            <strong>Secret</strong> (a back door that only counts once Reveal, Search or the GM finds it); a Lockout can freeze{' '}
            <strong>only its own section</strong>; a Control can <strong>open, switch off, reveal or lock</strong> other nodes when operated; and the
            same password on several nodes is a shared password (players get the ones that worked as buttons to try elsewhere). Under Heat and sysadmin
            sweep, <strong>Re-secure on alert</strong> has the sysadmin lock the last node the hackers opened.
          </li>
          <li>Each node's tier sets its DC. Click a node to edit its name, tier, password, contents and whether players can see it at the start.</li>
          <li>
            Countermeasures (Alarm, Trace, Feedback and so on) guard nodes: choose what they guard and what sets them off. Leave "guards" empty to guard the
            parent and its other children.
          </li>
          <li>
            <strong>Puzzles (ICE minigames).</strong> Tick "Add a puzzle" on any node that isn't a countermeasure: port knock, cipher rotors, passphrase,
            packet routing, firewall rules, signal sweep, packet crafting or IDS thresholds. Choose whether the hack check and the puzzle are both needed, either one is enough, or only the puzzle opens it
            and each successful check reveals a hint. A wrong answer counts as a failure, a bad packet route costs CP, and a tripped IDS sets off countermeasures that only fire on bad failures. Players never receive the answer;
            you see it on the run screen. A password or root access still gets past a puzzle.
          </li>
          <li>
            <strong>Objectives and payload.</strong> Select a node and tick <em>Victory goal</em> to make it something the hackers came for, and add
            loot, lore, intel or notes that players get when it's done. Or, in Network settings, add what the hackers came to do: gain root, break into a node, operate a
            control, or something you tick by hand. Players see a checklist; when it's done everyone sees OBJECTIVE COMPLETE and the payload text you
            wrote. You can ask for all objectives or any one, hide some until they're done, and make the hackers jack out to finish. With no
            objectives, root access is the goal.
          </li>
          <li>
            <strong>Heat and the sysadmin sweep.</strong> Set a heat limit and every failed check adds heat (2 for a bad miss). Set a sweep and a
            countdown runs from the start of the run. Either one puts the network on alert: every armed alarm and trace goes off. Anyone in the party
            can distract the sysadmin (Deception or Persuasion) to buy 2 rounds.
          </li>
          <li>
            <strong>Table extras.</strong> In Network settings, all off until you tick them. <em>Timing bar</em>: before a hack check, stop a sweeping
            marker inside a window for advantage. <em>Heist planning</em>: before the run, the crew makes scouting checks for intel, then spends it to
            map a node, prep an exploit (DC −2), learn a puzzle hint or get an insider tip (advantage); you press Start the run. <em>Complications
            deck</em>: a random twist every few rounds (or when you draw), such as a power flicker, a hot patch or a lucky break. <em>Rival
            hacker</em>: an NPC racing the crew to a node, one node a round; a counter-hack knocks them back. The <em>code matrix</em> and{' '}
            <em>signal trace</em> puzzles default to "puzzle gives an edge": the check still opens the node, and solving first gives advantage. Try
            the Data Heist template to see them all.
          </li>
          <li>Your work saves by itself. Use Export now and then to keep a backup file.</li>
        </ul>

        <h2>Optional rules</h2>
        <p>Switch these on per network in the editor's Network settings (select empty space on the map to see them).</p>
        <ul>
          <li>
            <strong>Dynamic Hacking.</strong> One lead hacker makes the checks; the others are support. The lead picks an approach for each node:{' '}
            <em>Hack</em> (brute force; can win root), <em>Deceive</em> (only a miss by 5 or more sets off countermeasures) or <em>Process</em> (scan the
            node to see what guards it and restore a little CP, without opening it). Support hackers press <em>Assist</em>: each success makes the lead's
            next check 2 easier, up to 4. Countermeasures cost the hacker CP; at half CP checks are 2 harder; at 0 CP they're thrown out. The GM picks the
            lead in the Hackers panel.
          </li>
          <li>
            <strong>Class options.</strong> Give a hacker a class in the Hackers panel. Cybermancers (Technomancers in Starfinder) can spend a slot for an
            easier check (tick it under Situation) or to restore CP. Engineers (Mechanics) can bypass a lockout by hand and patch in physically.
          </li>
          <li>
            <strong>Rules.</strong> Pick the game when you make a network: Esper Genesis, Esper Genesis with the Master Technician's Guide device ratings
            (ratings 0 to 4), or Starfinder 1st edition (DC 13 + 4 × tier, no advantage).
          </li>
        </ul>

        <h2>Extras</h2>
        <ul>
          <li>
            <strong>Pictures, audio and video in files.</strong> Paste an https:// link to a .png, .jpg, .gif, .mp3, .mp4 and so on into a file's text and it
            shows in place when the file is opened.
          </li>
          <li>
            <strong>Sound.</strong> Beeps, alarms, trace pings, static and soft keystrokes, all made in the browser. Switch it off with Sound in the
            top bar; set the volume, or turn off button clicks and typing sounds, under Effects.
          </li>
          <li>
            <strong>Static and glitches.</strong> Now and then the screen crackles with static or the signal glitches, and bigger hits (alarms, a
            threat striking, a crash) shake it harder. Under Effects choose Subtle, Intense or Off. Reduce motion turns them off, along with the CRT
            look. The glitches are short and dim, with no bright flashes.
          </li>
          <li>
            <strong>Install it.</strong> In Chrome or Edge use "Install app" in the address bar; on an iPhone or iPad use Share, then "Add to Home Screen".
            Table mode then works without an internet connection.
          </li>
          {auth.server && (
            <li>
              <strong>Shared templates.</strong> Signed-in GMs can share a network with everyone on this server from the editor ("Share as a template");
              it then appears under "Shared on this server" in the library.
            </li>
          )}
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
          <dd>While active, every other DC is higher (+2 in Esper Genesis; its tier in Starfinder). Hacking it removes the bonus and gives member rank.</dd>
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
