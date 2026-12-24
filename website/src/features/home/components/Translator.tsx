import clsx from 'clsx';
import { useState } from 'react';

import { Character } from '@site/src/components/primitives/Character';

import { RECORDINGS } from '../data/recordings';
import { VERSIONS } from '../data/versions';

import { Intro } from './Intro';
import { Section } from './Section';
import { describeExchange } from './Translator.helpers';
import styles from './Translator.module.css';

import type { FC, ReactNode } from 'react';

import type { Version } from '../data/versions';

/** seconds between one step appearing and the next */
const STEP_DELAY = 0.14;

/** seconds between one character blinking and the next */
const BLINK_DELAY = 0.6;

/** lets a visitor pick two versions and read what each side saw during a real call */
export const Translator: FC = () => {
  const [agent, setAgent] = useState<Version>('2025-06-18');
  const [server, setServer] = useState<Version>('2026-07-28');
  const { steps, note } = describeExchange(
    agent,
    server,
    RECORDINGS[agent][server],
  );

  return (
    <Section className={styles.translator} id="demo">
      <Intro title="Pick two strangers.">
        Choose the version your agent speaks and the version the tool speaks.
        Below is what each side saw on the wire, with Core MCP in between.
      </Intro>
      <div className={styles.board}>
        <div className={styles.pickers}>
          <VersionPicker
            label="Version the agent speaks"
            selected={agent}
            title="Your agent"
            onSelect={setAgent}
          />
          <Character className={styles.middle} label="Core MCP" name="core" />
          <VersionPicker
            isAlignedRight
            label="Version the server speaks"
            selected={server}
            title="The tool's server"
            onSelect={setServer}
          />
        </div>
        <div aria-live="polite" className={styles.tape}>
          {steps.map((step, position) => (
            <div
              className={styles.step}
              key={`${agent}-${server}-${step.name}`}
              style={{ animationDelay: `${position * STEP_DELAY}s` }}>
              <Message isQuestion={step.isQuestion} title={step.agentTitle}>
                {step.agentMessage}
              </Message>
              <div
                className={clsx(styles.arrow, step.isReturning && styles.back)}>
                <span>{step.name}</span>
                <svg aria-hidden="true" viewBox="0 0 150 26">
                  <path d="M4 13H138M126 3l14 10-14 10" />
                </svg>
              </div>
              <Message isQuestion={step.isQuestion} title={step.serverTitle}>
                {step.serverMessage}
              </Message>
            </div>
          ))}
          <p className={styles.note}>{note}</p>
        </div>
      </div>
      <div className={styles.score}>
        <div>
          <b>25 of 25</b>
          <p>
            pairs of versions completed a tool call with the same Core MCP
            gateway in between.
          </p>
        </div>
        <div>
          <b>45 of 45</b>
          <p>
            questions got their answer back, across every pair of versions that
            has questions.
          </p>
        </div>
        <p>
          Tested on 24 December 2026 with five real releases of the official SDK
          as the agents and the servers. The oldest agent connected over stdio,
          the others over HTTP.
        </p>
      </div>
    </Section>
  );
};

type VersionPickerProps = {
  title: string;
  label: string;
  selected: Version;
  isAlignedRight?: boolean;
  onSelect: (version: Version) => void;
};

const VersionPicker: FC<VersionPickerProps> = ({
  title,
  label,
  selected,
  isAlignedRight = false,
  onSelect,
}) => (
  <div>
    <p className={clsx(styles.label, isAlignedRight && styles.right)}>
      {title}
    </p>
    <div aria-label={label} className={styles.versions} role="group">
      {VERSIONS.map((version, position) => (
        <button
          aria-pressed={version === selected}
          className={styles.version}
          key={version}
          type="button"
          onClick={() => onSelect(version)}>
          <Character blinkOffset={position * BLINK_DELAY} name={version} />
          <span className={styles.name}>{version}</span>
        </button>
      ))}
    </div>
  </div>
);

type MessageProps = {
  title: string;
  isQuestion: boolean;
  children: ReactNode;
};

const Message: FC<MessageProps> = ({ title, isQuestion, children }) => (
  <div className={clsx(styles.message, isQuestion && styles.question)}>
    <strong>{title}</strong>
    <pre>{children}</pre>
  </div>
);
