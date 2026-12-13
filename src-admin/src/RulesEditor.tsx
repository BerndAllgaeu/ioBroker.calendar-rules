import type React from 'react';
import { ConfigGeneric, type ConfigGenericProps, type ConfigGenericState } from '@iobroker/json-config';
import RulesApp from './RulesApp';
import type { RuleRow } from './model';

/**
 * Regel-Editor als Custom Component von JSON-Config (Reiter "Regeln" der Instanz-Einstellungen).
 * Der Dialog des Admins speichert zentral: Aenderungen gehen per `onChange` nach `native.rules`.
 */
export default class RulesEditor extends ConfigGeneric<ConfigGenericProps, ConfigGenericState> {
    /** Der Editor haelt den Stand der Regeln selbst; Aenderungen von aussen (z. B. "Zuruecksetzen") laden ihn neu */
    private lastReported: unknown;
    private reload = 0;

    componentDidUpdate(prev: ConfigGenericProps): void {
        const rules = this.props.data?.rules as unknown;
        if (rules !== this.lastReported && rules !== (prev.data?.rules as unknown) && prev.data?.rules !== undefined) {
            this.reload++;
            this.lastReported = rules;
            this.forceUpdate();
        }
    }

    renderItem(): React.JSX.Element {
        const { socket, instance } = this.props.oContext;
        const rules = this.props.data?.rules as unknown;
        if (this.lastReported === undefined) {
            this.lastReported = rules;
        }
        return (
            <RulesApp
                key={this.reload}
                socket={socket}
                instance={instance}
                rules={Array.isArray(rules) ? (rules as RuleRow[]) : []}
                onRules={out => {
                    this.lastReported = out;
                    this.props.onChange('rules', out);
                }}
                onError={message => this.props.onError('rules', message)}
            />
        );
    }
}
