import type { ReactNode } from 'react'
import { Caps, Connector, FigureFrame, Station } from './figure-kit'

/** Props for {@link Team}. */
interface TeamProps {
  /** Whose part it is */
  team: 'feature team' | 'host team'
  /** The part */
  children: ReactNode
}

/**
 * A part of the figure under the name of the team that owns it.
 *
 * @param props - See {@link TeamProps}
 * @param props.team - Whose part it is
 * @param props.children - The part
 * @returns The part, named
 */
function Team({ team, children }: TeamProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 [&>.pa-station]:flex-1" data-team={team}>
      <Caps className={team === 'feature team' ? 'pa-team-feature' : 'pa-team-host'}>{team}</Caps>
      {children}
    </div>
  )
}

/**
 * The two moments Features joins two teams: once when the feature team ships
 * a shell and the host team installs it, and again on every page load, when
 * the host page and the feature app speak over one channel. The shell package
 * is the only thing that crosses at build time, and the contract the only
 * thing they share at run time.
 *
 * @returns The figure
 */
export function FeaturesHandoff() {
  return (
    <FigureFrame label="Two moments. To build and ship, the feature team's config and contract go through hf build into a shell package, which the host team installs with npm. At run time, the host page and the feature app exchange contract messages over one nexus channel.">
      <Caps>build and ship</Caps>
      <div className="mt-3 flex flex-col items-stretch @2xl:flex-row">
        <Team team="feature team">
          <Station mono title="feature.config.* + contract" note="what the feature is and what it says" />
        </Team>
        <div className="flex flex-col @2xl:justify-end @2xl:pb-3">
          <Connector label="hf build" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 [&>.pa-station]:flex-1">
          <Caps className="pa-team-feature">what crosses</Caps>
          <Station own title="shell package" note="the host runtime, the contract and the feature's URL" />
        </div>
        <div className="flex flex-col @2xl:justify-end @2xl:pb-3">
          <Connector label="npm install" />
        </div>
        <Team team="host team">
          <Station title="host page" note="installs one package and nothing else" />
        </Team>
      </div>

      <div className="pa-divider my-6 border-t border-dashed" />

      <Caps>run, on every page load</Caps>
      <div className="mt-3 flex flex-col items-stretch @2xl:flex-row">
        <Team team="host team">
          <Station title="host page" note="opens the feature in a display mode" />
        </Team>
        <div className="flex flex-[1.4] flex-col items-stretch px-1 @2xl:justify-end @2xl:pb-3">
          <Connector both long label="one nexus channel · contract messages only" />
        </div>
        <Team team="feature team">
          <Station title="feature app" note={<code className="font-mono">createFeature()</code>} />
        </Team>
      </div>
    </FigureFrame>
  )
}
